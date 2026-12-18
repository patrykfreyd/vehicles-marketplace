import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import sharp from 'sharp';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadEnv, redisConnectionOptions, type Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import type {
  ConversationClientEvents,
  ConversationServerEvents,
} from '@vehicles-marketplace/validation';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import type { Auth } from '../auth/auth-instance';
import { NotificationsService } from '../notifications/notifications.service';
import {
  ViewingNotifications,
  type ViewingNotificationJob,
} from '../notifications/viewing-notifications';
import { ArrangementsService } from './arrangements.service';
import { ConversationsGateway, type ConversationSocketData } from './conversations.gateway';
import { ConversationsService } from './conversations.service';
import { DraftReplyService } from './draft-reply.service';

type ChatSocket = Socket<ConversationServerEvents, ConversationClientEvents>;
const enabled = process.env.API_TEST_HAS_REAL_DB === 'true' && Boolean(process.env.REDIS_URL);

describe.skipIf(!enabled)('Messaging with Postgres, Redis and Socket.IO', () => {
  const fixture = `test-chat-${randomUUID()}`;
  const buyer = `${fixture}-buyer`;
  const seller = `${fixture}-seller`;
  const outsider = `${fixture}-outsider`;
  const users = [buyer, seller, outsider];
  const sockets: ChatSocket[] = [];
  const files = new Map<string, Buffer>();
  const http = createServer();
  const server = new Server<
    ConversationClientEvents,
    ConversationServerEvents,
    never,
    ConversationSocketData
  >(http, { transports: ['websocket'] });
  let redis: Redis;
  let chats: ConversationsService;
  let drafts: DraftReplyService;
  let arrangements: ArrangementsService;
  let viewingNotifications: ViewingNotifications;
  let queue: Queue<ViewingNotificationJob>;
  let baseUrl: string;

  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL!);
    const config = new ConfigService<Env, true>(
      loadEnv({
        ...process.env,
        APP_ENV: 'test',
        AUTH_SECRET: 'conversation-integration-test',
        OPENAI_API_KEY: '',
      }),
    );
    const getSession = ({ headers }: { headers: Headers }) => {
      const id = headers.get('cookie')?.replace(/^test-session=/, '') ?? '';
      return users.includes(id)
        ? {
            user: { id, createdAt: new Date(), emailVerified: true },
            session: { expiresAt: new Date(Date.now() + 60_000) },
          }
        : null;
    };
    const gateway = new ConversationsGateway({ api: { getSession } } as unknown as Auth, config);
    gateway.afterInit(server.of('/conversations'));
    const storage: StorageService = {
      upload: async (buffer, path) => {
        files.set(path, buffer);
        return { path, url: path };
      },
      delete: async (path) => {
        files.delete(path);
      },
      download: async (path) => files.get(path)!,
      getUrl: (path) => path,
    };
    const notifications = new NotificationsService();
    queue = new Queue('viewings', {
      prefix: fixture,
      connection: redisConnectionOptions(process.env.REDIS_URL!),
    });
    viewingNotifications = new ViewingNotifications(queue, notifications);
    arrangements = new ArrangementsService(notifications, viewingNotifications, gateway);
    chats = new ConversationsService(storage, notifications, gateway);
    drafts = new DraftReplyService(redis, config);
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const address = http.address();
    if (!address || typeof address === 'string') throw new Error('Test server is unavailable');
    baseUrl = `http://127.0.0.1:${address.port}/conversations`;

    await db.user.createMany({ data: users.map((id) => ({ id, email: `${id}@example.com` })) });
    await db.deviceToken.create({
      data: { userId: seller, token: `ExponentPushToken[${fixture}]`, platform: 'ios' },
    });
    await db.make.create({ data: { id: fixture, name: fixture } });
    await db.model.create({ data: { id: fixture, makeId: fixture, name: 'Saloon' } });
    await db.generation.create({
      data: { id: fixture, modelId: fixture, code: 'A1', productionStartYear: 2020 },
    });
    await db.derivative.create({
      data: {
        id: fixture,
        generationId: fixture,
        name: 'Saloon 2.0',
        status: 'APPROVED',
        bodyStyle: 'SALOON',
        fuel: 'PETROL',
        drivetrain: 'RWD',
      },
    });
    await db.equipment.create({ data: { id: fixture, name: fixture, category: 'Comfort' } });
    await db.vehicle.create({
      data: {
        id: fixture,
        ownerId: seller,
        derivativeId: fixture,
        registration: 'AB20XYZ',
        mileageMiles: 12_000,
        equipment: { create: { id: fixture, equipmentId: fixture } },
      },
    });
    await db.listing.create({
      data: {
        id: fixture,
        vehicleId: fixture,
        sellerId: seller,
        status: 'LIVE',
        title: 'Example saloon',
        pricePence: 1_000_000,
      },
    });
  }, 60_000);

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await server.close();
    if (redis) {
      await redis.del(`MESSAGE_DRAFT:${seller}`);
      redis.disconnect();
    }
    if (queue) {
      await queue.obliterate({ force: true });
      await queue.close();
    }
    await db.notification.deleteMany({ where: { listingId: fixture } });
    await db.messageAttachment.deleteMany({
      where: { message: { conversation: { listingId: fixture } } },
    });
    await db.message.deleteMany({ where: { conversation: { listingId: fixture } } });
    await db.offer.deleteMany({ where: { conversation: { listingId: fixture } } });
    await db.viewingRequest.deleteMany({ where: { conversation: { listingId: fixture } } });
    await db.conversation.deleteMany({ where: { listingId: fixture } });
    await db.listing.deleteMany({ where: { id: fixture } });
    await db.vehicle.deleteMany({ where: { id: fixture } });
    await db.equipment.deleteMany({ where: { id: fixture } });
    await db.derivative.deleteMany({ where: { id: fixture } });
    await db.generation.deleteMany({ where: { id: fixture } });
    await db.model.deleteMany({ where: { id: fixture } });
    await db.make.deleteMany({ where: { id: fixture } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }, 60_000);

  function openSocket(conversationId: string, userId?: string) {
    const socket: ChatSocket = io(baseUrl, {
      query: { conversationId },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      extraHeaders: userId ? { cookie: `test-session=${userId}` } : {},
    });
    sockets.push(socket);
    return socket;
  }

  it('reuses the listing thread and sends a push request for the offline first enquiry', async () => {
    const [first, second] = await Promise.all([
      chats.start(buyer, fixture),
      chats.start(buyer, fixture),
    ]);
    const id = first.id;
    expect(second.id).toBe(id);
    expect(await chats.list(seller)).toEqual([]);
    await expect(chats.start(seller, fixture)).rejects.toThrow('own advert');
    await expect(chats.history(outsider, id)).rejects.toThrow('Conversation not found');
    await expect(chats.send(seller, id, 'Hello')).rejects.toThrow('Wait for the buyer');

    const message = await chats.send(buyer, id, 'Does it have heated seats?');
    const notification = await db.notification.findFirstOrThrow({
      where: { eventKey: message.id, userId: seller },
      include: { deliveries: true },
    });
    expect(notification).toMatchObject({
      type: 'NEW_ENQUIRY',
      payload: { conversationId: id, listingId: fixture },
      deliveries: expect.arrayContaining([expect.objectContaining({ channel: 'PUSH' })]),
    });
    expect(await chats.list(seller)).toMatchObject([{ id, unreadCount: 1 }]);
    expect(await db.listingMetricsDaily.findFirst({ where: { listingId: fixture } })).toMatchObject(
      {
        date: new Date(`${message.createdAt.slice(0, 10)}T00:00:00.000Z`),
        messages: 1,
      },
    );
  }, 30_000);

  it('sends contact details successfully, flags the message and warns only its sender', async () => {
    const { id } = await chats.start(buyer, fixture);
    const message = await chats.send(buyer, id, 'Call me on 07700 900123 or WhatsApp.');
    try {
      expect(message).toMatchObject({ safetyWarning: expect.stringContaining('For your safety') });
      expect(await db.fraudFlag.findFirst({ where: { entityId: message.id } })).toMatchObject({
        entityType: 'MESSAGE',
        flagType: 'SUSPECTED_OFFPLATFORM_CONTACT',
        details: { senderId: buyer, conversationId: id, phoneCount: 1, platforms: ['whatsapp'] },
      });
      const history = await chats.history(seller, id);
      expect(history.items.find((row) => row.id === message.id)).toMatchObject({
        body: message.body,
      });
      expect(history.items.find((row) => row.id === message.id)).not.toHaveProperty(
        'safetyWarning',
      );
    } finally {
      await db.fraudFlag.deleteMany({ where: { entityId: message.id } });
    }
  });

  it('authorizes room membership, delivers live in under one second and falls back after disconnect', async () => {
    const { id } = await chats.start(buyer, fixture);
    const errors = await Promise.all(
      [openSocket(id), openSocket(id, outsider)].map(
        (socket) => new Promise<Error>((resolve) => socket.once('connect_error', resolve)),
      ),
    );
    for (const error of errors) {
      expect(error.message).toBe('Conversation unavailable');
    }
    const sender = openSocket(id, buyer);
    const recipient = openSocket(id, seller);
    await Promise.all(
      [sender, recipient].map(
        (socket) =>
          new Promise<void>((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('connect_error', reject);
          }),
      ),
    );
    const typing = new Promise<void>((resolve) => recipient.once('typing', resolve));
    sender.emit('typing');
    await typing;

    const received = new Promise<unknown>((resolve) => recipient.once('message:new', resolve));
    const live = await chats.send(buyer, id, 'Are both keys included?');
    const committedAt = performance.now();
    await expect(received).resolves.toEqual(live);
    expect(performance.now() - committedAt).toBeLessThan(1000);
    expect(await db.notification.count({ where: { eventKey: live.id } })).toBe(0);
    const read = new Promise<unknown>((resolve) => sender.once('message:read', resolve));
    await chats.read(seller, id, live.id);
    await expect(read).resolves.toMatchObject({ messageIds: expect.arrayContaining([live.id]) });
    expect((await chats.history(buyer, id)).items.at(-1)?.readAt).toBeTruthy();

    const [sellerSocket] = await server
      .of('/conversations')
      .fetchSockets()
      .then((clients) => clients.filter((client) => client.data.userId === seller));
    expect(sellerSocket).toBeDefined();
    sellerSocket?.disconnect();
    const offline = await chats.send(buyer, id, 'Thanks');
    expect(await db.notification.findFirst({ where: { eventKey: offline.id } })).toMatchObject({
      type: 'NEW_MESSAGE',
      userId: seller,
    });
  }, 30_000);

  it('stores a private resized photo and paginates history without overlap', async () => {
    const { id } = await chats.start(buyer, fixture);
    const buffer = await sharp({
      create: { width: 1800, height: 1000, channels: 3, background: '#333333' },
    })
      .png()
      .toBuffer();
    const message = await chats.send(buyer, id, '', {
      buffer,
      mimetype: 'image/png',
    } as Express.Multer.File);
    const attachment = message.attachments[0]!;
    await expect(chats.attachment(outsider, id, attachment.id)).rejects.toThrow(
      'Conversation not found',
    );
    const stored = await chats.attachment(seller, id, attachment.id);
    expect(stored.mimeType).toBe('image/jpeg');
    expect(await sharp(stored.buffer).metadata()).toMatchObject({ width: 1600, format: 'jpeg' });
    expect([...files.keys()]).toEqual([`.messages/${attachment.id}.jpg`]);

    await db.message.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        id: `${fixture}-history-${index}`,
        conversationId: id,
        senderId: seller,
        body: 'Earlier message',
        createdAt: new Date(index),
      })),
    });
    const initial = await chats.history(buyer, id);
    const older = await chats.history(buyer, id, initial.nextCursor);
    expect(initial.items).toHaveLength(25);
    expect(initial.items.at(-1)?.id).toBe(message.id);
    expect(older.items.length).toBeGreaterThan(0);
    expect(
      older.items.some((item) => initial.items.some(({ id: visible }) => item.id === visible)),
    ).toBe(false);
    expect(older.nextCursor).toBeUndefined();
  }, 30_000);

  it('grounds the seller draft, sends nothing and enforces the seller-wide daily limit', async () => {
    const { id } = await chats.start(buyer, fixture);
    const question = 'Can you confirm whether the car has heated seats?';
    await chats.send(buyer, id, question);
    const ai = vi
      .spyOn(VehicleAi.prototype, 'selectReplyFacts')
      .mockResolvedValue(['Heated seats']);
    await expect(drafts.suggest(buyer, id)).rejects.toThrow('Only the seller');
    const before = await db.message.count({ where: { conversationId: id } });
    const draft = await drafts.suggest(seller, id);
    expect(draft.suggestedReply).toContain('I’ll need to check');
    expect(draft.suggestedReply).not.toMatch(/heated seats/i);
    expect(ai).toHaveBeenCalledWith(
      expect.objectContaining({ equipment0: `Equipment: ${fixture}` }),
      question,
    );
    expect(await db.message.count({ where: { conversationId: id } })).toBe(before);

    const other = await chats.start(outsider, fixture);
    await chats.send(outsider, other.id, 'Is the car available?');
    const timestamp = Date.now() - 1000;
    const priorRequests = Array.from({ length: 28 }, (_, index) => [
      timestamp,
      `prior-${index}`,
    ]).flat();
    await redis.zadd(`MESSAGE_DRAFT:${seller}`, ...priorRequests);
    await drafts.suggest(seller, other.id);
    await expect(drafts.suggest(seller, id)).rejects.toMatchObject({ status: 429 });
    expect(ai).toHaveBeenCalledTimes(2);
  }, 30_000);

  it('serializes replacement offers, caps counters, and reserves the listing when the buyer accepts the counter', async () => {
    const { id } = await chats.start(buyer, fixture);
    await expect(arrangements.createOffer(seller, id, 850_000)).rejects.toThrow('Only the buyer');
    await expect(arrangements.createOffer(outsider, id, 850_000)).rejects.toThrow(
      'Conversation not found',
    );

    const { message: first } = await arrangements.createOffer(buyer, id, 850_000);
    const replacements = await Promise.all([
      arrangements.createOffer(buyer, id, 875_000),
      arrangements.createOffer(buyer, id, 900_000),
    ]);
    expect(replacements.flatMap(({ withdrawn }) => withdrawn)).toContainEqual(
      expect.objectContaining({
        id: first.id,
        offer: expect.objectContaining({ status: 'WITHDRAWN' }),
      }),
    );
    const open = await db.offer.findMany({ where: { conversationId: id, status: 'PENDING' } });
    expect(open).toHaveLength(1);
    const offerId = open[0]!.id;
    const original = replacements.find(({ message }) => message.offer?.id === offerId)!.message;
    const counter = { action: 'counter', counterAmountPence: 950_000 } as const;
    for (const response of [{ action: 'accept' }, { action: 'decline' }, counter] as const) {
      await expect(arrangements.respondToOffer(buyer, offerId, response)).rejects.toThrow(
        'Only the seller',
      );
    }
    await expect(
      arrangements.respondToOffer(outsider, offerId, { action: 'accept' }),
    ).rejects.toThrow('Offer not found');

    const socket = openSocket(id, buyer);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    const liveUpdate = new Promise<unknown>((resolve) => socket.once('message:updated', resolve));
    const updated = await arrangements.respondToOffer(seller, offerId, counter);
    expect(updated).toMatchObject({
      id: original.id,
      offer: { status: 'COUNTERED', counterAmountPence: 950_000 },
    });
    await expect(liveUpdate).resolves.toEqual(updated);
    expect(await db.listing.findUnique({ where: { id: fixture } })).toMatchObject({
      status: 'LIVE',
      reservedAt: null,
    });
    await expect(arrangements.respondToOffer(seller, offerId, counter)).rejects.toThrow(
      'already made a counteroffer',
    );
    await expect(
      arrangements.respondToOffer(seller, offerId, { action: 'accept-counter' }),
    ).rejects.toThrow('Only the buyer');
    const accepted = await arrangements.respondToOffer(buyer, offerId, {
      action: 'accept-counter',
    });
    expect(accepted).toMatchObject({
      id: original.id,
      offer: { status: 'ACCEPTED', respondedAt: expect.any(String) },
    });
    expect(await db.listing.findUnique({ where: { id: fixture } })).toMatchObject({
      status: 'RESERVED',
      reservedAt: new Date(accepted.offer!.respondedAt!),
    });
    expect(
      (await chats.history(seller, id)).items.filter((message) => message.offer?.id === offerId),
    ).toMatchObject([{ id: original.id, offer: { status: 'ACCEPTED' } }]);
  }, 30_000);

  it('reserves an eligible listing on seller acceptance and rejects acceptance once sold', async () => {
    const { id } = await chats.start(buyer, fixture);
    const { message: direct } = await arrangements.createOffer(buyer, id, 875_000);
    const offerId = direct.offer!.id;
    await db.listing.update({ where: { id: fixture }, data: { status: 'SOLD' } });
    await expect(
      arrangements.respondToOffer(seller, offerId, { action: 'accept' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await db.offer.findUnique({ where: { id: offerId } })).toMatchObject({
      status: 'PENDING',
      respondedAt: null,
    });
    expect(await db.listing.findUnique({ where: { id: fixture } })).toMatchObject({
      status: 'SOLD',
    });

    await db.listing.update({ where: { id: fixture }, data: { status: 'PAUSED' } });
    const accepted = await arrangements.respondToOffer(seller, offerId, { action: 'accept' });
    expect(accepted).toMatchObject({
      id: direct.id,
      offer: { status: 'ACCEPTED', respondedAt: expect.any(String) },
    });
    const reservedAt = new Date(accepted.offer!.respondedAt!);
    expect(await db.listing.findUnique({ where: { id: fixture } })).toMatchObject({
      status: 'RESERVED',
      reservedAt,
    });

    const { message: subsequent } = await arrangements.createOffer(buyer, id, 890_000);
    await arrangements.respondToOffer(seller, subsequent.offer!.id, { action: 'accept' });
    expect(await db.listing.findUnique({ where: { id: fixture } })).toMatchObject({
      status: 'RESERVED',
      reservedAt,
    });
  }, 30_000);

  it('confirms the suggested time and schedules exactly three deduplicated jobs', async () => {
    const { id } = await chats.start(buyer, fixture);
    const day = 24 * 60 * 60_000;
    const proposedAt = new Date(Date.now() + 2 * day).toISOString();
    const alternativeAt = new Date(Date.now() + 3 * day).toISOString();
    await expect(arrangements.createViewing(seller, id, proposedAt)).rejects.toThrow(
      'Only the buyer',
    );
    await expect(arrangements.createViewing(buyer, id, new Date(0).toISOString())).rejects.toThrow(
      'future',
    );
    const message = await arrangements.createViewing(buyer, id, proposedAt);
    const viewingId = message.viewingRequest!.id;
    const alternative = { action: 'suggest-alternative', alternativeAt } as const;
    for (const response of [{ action: 'accept' }, { action: 'decline' }, alternative] as const) {
      await expect(arrangements.respondToViewing(buyer, viewingId, response)).rejects.toThrow(
        'Only the seller',
      );
    }
    await expect(
      arrangements.respondToViewing(seller, viewingId, alternative),
    ).resolves.toMatchObject({
      id: message.id,
      viewingRequest: { status: 'RESCHEDULED', alternativeAt },
    });
    await expect(arrangements.respondToViewing(seller, viewingId, alternative)).rejects.toThrow(
      'already suggested',
    );
    await expect(
      arrangements.respondToViewing(seller, viewingId, { action: 'accept-alternative' }),
    ).rejects.toThrow('Only the buyer');
    await expect(
      arrangements.respondToViewing(buyer, viewingId, { action: 'accept-alternative' }),
    ).resolves.toMatchObject({
      id: message.id,
      viewingRequest: { confirmedAt: alternativeAt, status: 'ACCEPTED' },
    });
    await expect(
      arrangements.respondToViewing(buyer, viewingId, { action: 'accept-alternative' }),
    ).rejects.toThrow('no longer awaiting');
    await expect(
      arrangements.respondToViewing(buyer, viewingId, { action: 'outcome', outcome: 'VIEWED' }),
    ).rejects.toThrow('two hours');

    await vi.waitFor(async () => {
      const row = await db.viewingRequest.findUniqueOrThrow({ where: { id: viewingId } });
      expect(row.jobsScheduledAt).toBeTruthy();
    });
    await db.viewingRequest.update({ where: { id: viewingId }, data: { jobsScheduledAt: null } });
    await viewingNotifications.schedulePending();
    const jobs = (await queue.getDelayed()).filter((job) => job.data.viewingId === viewingId);
    expect(jobs).toHaveLength(3);
    expect(jobs.map((job) => job.data.targetAt).sort()).toEqual([
      Date.parse(alternativeAt) - day,
      Date.parse(alternativeAt) - day / 24,
      Date.parse(alternativeAt) + day / 12,
    ]);
    for (const job of jobs) expect(job.timestamp + job.delay).toBe(job.data.targetAt);
    await expect(arrangements.viewings(buyer, 'buyer')).resolves.toContainEqual(
      expect.objectContaining({ viewing: expect.objectContaining({ id: viewingId }) }),
    );
    await expect(arrangements.viewings(seller, 'seller')).resolves.toContainEqual(
      expect.objectContaining({ viewing: expect.objectContaining({ id: viewingId }) }),
    );
    await expect(arrangements.viewings(buyer, 'seller')).resolves.toEqual([]);
    await expect(arrangements.viewings(outsider, 'buyer')).resolves.toEqual([]);

    const other = await arrangements.createViewing(buyer, id, proposedAt);
    await expect(
      arrangements.respondToViewing(seller, other.viewingRequest!.id, { action: 'decline' }),
    ).resolves.toMatchObject({
      id: other.id,
      viewingRequest: { status: 'DECLINED', confirmedAt: null },
    });
  }, 30_000);

  it('delivers the one-hour reminder to both participants through a real delayed BullMQ job', async () => {
    const { id } = await chats.start(buyer, fixture);
    const proposedAt = new Date(Date.now() + 60 * 60_000 + 2_000).toISOString();
    const message = await arrangements.createViewing(buyer, id, proposedAt);
    const viewingId = message.viewingRequest!.id;
    const worker = new Worker<ViewingNotificationJob>(
      'viewings',
      (job) => viewingNotifications.deliver(job.data),
      {
        prefix: fixture,
        connection: redisConnectionOptions(process.env.REDIS_URL!),
      },
    );
    try {
      await arrangements.respondToViewing(seller, viewingId, { action: 'accept' });
      await vi.waitFor(
        async () => {
          const reminders = await db.notification.findMany({
            where: { eventKey: `viewing-${viewingId}-1h` },
          });
          expect(reminders.map(({ userId }) => userId).sort()).toEqual([buyer, seller].sort());
          expect(
            reminders.every(
              ({ type, createdAt }) =>
                type === 'VIEWING_REMINDER' && createdAt.getTime() < Date.parse(proposedAt),
            ),
          ).toBe(true);
        },
        { timeout: 10_000, interval: 100 },
      );
      expect(await db.notification.count({ where: { eventKey: `viewing-${viewingId}-24h` } })).toBe(
        0,
      );
    } finally {
      await worker.close();
    }
  }, 30_000);

  it.each(['VIEWED', 'NO_SHOW', 'CANCELLED'] as const)(
    'links the buyer follow-up and records %s on the correct viewing',
    async (outcome) => {
      const { id } = await chats.start(buyer, fixture);
      const proposedAt = new Date(Date.now() + 48 * 60 * 60_000).toISOString();
      const message = await arrangements.createViewing(buyer, id, proposedAt);
      const viewingId = message.viewingRequest!.id;
      await arrangements.respondToViewing(seller, viewingId, { action: 'accept' });
      await expect(
        arrangements.respondToViewing(seller, viewingId, { action: 'outcome', outcome }),
      ).rejects.toThrow('Only the buyer');
      await expect(
        arrangements.respondToViewing(outsider, viewingId, { action: 'outcome', outcome }),
      ).rejects.toThrow('Viewing request not found');
      const confirmedAt = new Date(Date.now() - 3 * 60 * 60_000);
      await db.viewingRequest.update({ where: { id: viewingId }, data: { confirmedAt } });
      await viewingNotifications.deliver({
        viewingId,
        key: 'followup',
        targetAt: confirmedAt.getTime() + 2 * 60 * 60_000,
      });
      expect(
        await db.notification.findMany({
          where: { type: 'VIEWING_FOLLOWUP', eventKey: `viewing-${viewingId}-followup` },
        }),
      ).toMatchObject([
        { userId: buyer, payload: { viewingRequestId: viewingId, conversationId: id } },
      ]);
      const response = { action: 'outcome', outcome } as const;
      const recorded = await arrangements.respondToViewing(buyer, viewingId, response);
      expect(recorded).toMatchObject({ id: message.id, viewingRequest: { outcome } });
      await expect(arrangements.respondToViewing(buyer, viewingId, response)).resolves.toEqual(
        recorded,
      );
      expect(await db.viewingRequest.findUnique({ where: { id: viewingId } })).toMatchObject({
        outcome,
      });
    },
    30_000,
  );
});
