import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import sharp from 'sharp';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadEnv, type Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import type {
  ConversationClientEvents,
  ConversationServerEvents,
} from '@vehicles-marketplace/validation';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import type { Auth } from '../auth/auth-instance';
import { NotificationsService } from '../notifications/notifications.service';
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
    chats = new ConversationsService(storage, new NotificationsService(), gateway);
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
    await db.notification.deleteMany({ where: { listingId: fixture } });
    await db.messageAttachment.deleteMany({
      where: { message: { conversation: { listingId: fixture } } },
    });
    await db.message.deleteMany({ where: { conversation: { listingId: fixture } } });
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
});
