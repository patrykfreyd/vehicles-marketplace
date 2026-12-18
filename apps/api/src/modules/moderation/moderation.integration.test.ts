import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import type Redis from 'ioredis';
import { createAuthInstance } from '../auth/auth-instance';
import type { EmailService } from '../auth/email/email.service';
import type { ConversationsGateway } from '../conversations/conversations.gateway';
import { ConversationsService } from '../conversations/conversations.service';
import { PersonalizationService } from '../discover/personalization.service';
import { ListingsService } from '../listings/listings.service';
import { FakePostcodeGeocoder } from '../listings/geocoding/postcode-geocoder.fake';
import { NotificationsService } from '../notifications/notifications.service';
import { PublicPagesService } from '../research/public-pages.service';
import { SearchService } from '../search/search.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { ModerationService } from './moderation.service';

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')(
  'Moderation with Postgres and Better Auth',
  () => {
    const fixture = 'test-mod-' + randomUUID();
    const buyer = fixture + '-buyer';
    const admin = fixture + '-admin';
    const other = fixture + '-other';
    const email = fixture + '@example.com';
    const password = 'moderation-test-password';
    const storage = { getUrl: (path: string) => path } as StorageService;
    const gateway = {
      disconnectUser: vi.fn(),
      disconnectPair: vi.fn(),
      bothConnected: () => false,
      emit: vi.fn(),
    } as unknown as ConversationsGateway;
    const notifications = new NotificationsService();
    const service = new ModerationService(notifications, gateway);
    const chats = new ConversationsService(storage, notifications, gateway);
    const search = new SearchService(storage);
    const listings = new ListingsService(new VehiclesService(), new FakePostcodeGeocoder());
    const user = (id: string): CurrentUser => ({
      id,
      email: id + '@example.com',
      emailVerified: true,
      isAdmin: id === admin,
      displayName: id,
    });
    const auth = createAuthInstance(
      {
        AUTH_SECRET: 'a'.repeat(32),
        APP_URL: 'http://localhost:3000',
        API_URL: 'http://localhost:3001',
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: '',
      },
      db,
      { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) } as unknown as EmailService,
      { incr: vi.fn().mockResolvedValue(1), expire: vi.fn() } as unknown as Redis,
    );
    let seller: string;
    let headers: Headers;

    beforeAll(async () => {
      const signed = await auth.api.signUpEmail({
        body: { email, name: 'Moderation test seller', password },
      });
      seller = signed.user.id;
      headers = new Headers({ authorization: 'Bearer ' + signed.token });
      await db.user.createMany({
        data: [buyer, admin, other].map((id) => ({
          id,
          email: id + '@example.com',
          isAdmin: id === admin,
        })),
      });
      await db.make.create({ data: { id: fixture, name: fixture } });
      await db.model.create({ data: { id: fixture, makeId: fixture, name: 'Saloon' } });
      await db.generation.create({
        data: { id: fixture, modelId: fixture, code: 'Test', productionStartYear: 2020 },
      });
      await db.derivative.create({
        data: {
          id: fixture,
          generationId: fixture,
          name: 'Saloon',
          status: 'APPROVED',
          bodyStyle: 'SALOON',
          fuel: 'PETROL',
          drivetrain: 'RWD',
        },
      });
      await db.vehicle.create({
        data: {
          id: fixture,
          ownerId: seller,
          derivativeId: fixture,
          registration: 'AB20XYZ',
          mileageMiles: 12000,
        },
      });
      await db.listing.create({
        data: {
          id: fixture,
          vehicleId: fixture,
          sellerId: seller,
          status: 'LIVE',
          title: 'Test advert',
          pricePence: 1000000,
        },
      });
    }, 60_000);

    afterAll(async () => {
      const users = [buyer, admin, other, seller].filter(Boolean);
      await db.report.deleteMany({ where: { reporterId: { in: users } } });
      await db.fraudFlag.deleteMany({ where: { entityId: { in: [fixture, ...users] } } });
      await db.moderationAction.deleteMany({ where: { moderatorId: admin } });
      await db.moderationAppeal.deleteMany({ where: { email } });
      const conversations = await db.conversation.findMany({
        where: { listingId: fixture },
        select: { id: true },
      });
      await db.message.deleteMany({
        where: { conversationId: { in: conversations.map((c) => c.id) } },
      });
      await db.conversation.deleteMany({ where: { listingId: fixture } });
      await db.listingMetricsDaily.deleteMany({ where: { listingId: fixture } });
      await db.listing.deleteMany({ where: { id: fixture } });
      await db.vehicle.deleteMany({ where: { id: fixture } });
      await db.derivative.deleteMany({ where: { id: fixture } });
      await db.generation.deleteMany({ where: { id: fixture } });
      await db.model.deleteMany({ where: { id: fixture } });
      await db.make.deleteMany({ where: { id: fixture } });
      await db.verification.deleteMany({ where: { identifier: email } });
      await db.user.deleteMany({ where: { id: { in: users } } });
    }, 60_000);

    it('combines reports and flags, enforces blocking, audits suspension and revokes real sessions', async () => {
      expect(await auth.api.getSession({ headers })).toMatchObject({ user: { id: seller } });
      const report = await service.report(buyer, {
        entityType: 'LISTING',
        entityId: fixture,
        reason: 'SUSPECTED_SCAM',
      });
      await db.fraudFlag.create({
        data: {
          id: fixture,
          entityType: 'LISTING',
          entityId: fixture,
          flagType: 'SUSPICIOUSLY_LOW_PRICE',
          details: { price: 1000000 },
        },
      });
      const queue = await service.queue({ entityType: 'LISTING', severity: 'HIGH', page: 1 });
      expect(queue.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: report.id,
            source: 'REPORT',
            content: expect.objectContaining({ title: 'Test advert' }),
          }),
          expect.objectContaining({ id: fixture, source: 'FRAUD_FLAG' }),
        ]),
      );
      expect(
        (await service.queue({ reason: 'SUSPECTED_SCAM', source: 'FRAUD_FLAG', page: 1 })).total,
      ).toBe(0);

      const conversation = await chats.start(buyer, fixture);
      const message = await chats.send(buyer, conversation.id, 'Is it available?');
      await expect(
        service.report(other, { entityType: 'MESSAGE', entityId: message.id, reason: 'SPAM' }),
      ).rejects.toThrow('Message not found');
      await service.report(seller, { entityType: 'MESSAGE', entityId: message.id, reason: 'SPAM' });
      await service.block(buyer, seller);
      await service.block(buyer, seller);
      expect(await service.blocked(buyer)).toHaveLength(1);
      await expect(chats.send(buyer, conversation.id, 'Hello')).rejects.toThrow('blocked');
      await expect(chats.send(seller, conversation.id, 'Yes')).rejects.toThrow('blocked');
      expect(await chats.list(buyer)).toEqual([]);
      expect(await chats.list(seller)).toEqual([]);
      const request = { derivativeIds: [fixture], sort: 'NEWEST' as const, page: 1, pageSize: 20 };
      expect((await search.search(request, undefined, undefined, buyer)).total).toBe(0);
      expect((await search.search(request, undefined, undefined, other)).total).toBe(1);
      expect((await new PersonalizationService().rank(buyer)).ids).not.toContain(fixture);
      await service.unblock(buyer, seller);
      expect((await search.search(request, undefined, undefined, buyer)).total).toBe(1);
      await chats.send(seller, conversation.id, 'Yes');

      await service.decide(admin, 'REPORT', report.id, {
        action: 'WARN',
        reason: 'Check advert accuracy',
      });
      expect(
        await db.notification.findFirst({ where: { userId: seller, type: 'MODERATION_WARNING' } }),
      ).toMatchObject({ body: 'Check advert accuracy' });
      await service.decide(admin, 'FRAUD_FLAG', fixture, {
        action: 'SUSPEND_LISTING',
        reason: 'Investigated',
      });
      expect((await db.listing.findUniqueOrThrow({ where: { id: fixture } })).status).toBe(
        'SUSPENDED',
      );
      expect((await search.search(request)).total).toBe(0);
      await expect(new PublicPagesService(storage).listing(fixture)).rejects.toThrow(
        'Listing not found',
      );
      await expect(listings.getById(user(buyer), fixture)).rejects.toThrow('Listing not found');
      expect(
        (
          await listings.list(user(seller), {
            sellerId: 'me',
            status: 'SUSPENDED',
            page: 1,
            pageSize: 20,
          })
        ).items[0]?.status,
      ).toBe('SUSPENDED');
      await expect(listings.updateStatus(user(seller), fixture, 'LIVE')).rejects.toThrow(
        'suspended',
      );
      const history = await service.history('LISTING', fixture);
      expect(history.items.map((item) => item.status)).toEqual(
        expect.arrayContaining(['CONFIRMED', 'RESOLVED']),
      );
      expect(history.actions.map((action) => action.action)).toEqual(
        expect.arrayContaining(['WARN', 'SUSPEND_LISTING']),
      );
      await expect(
        service.decide(admin, 'FRAUD_FLAG', fixture, { action: 'DISMISS' }),
      ).rejects.toThrow('already been reviewed');

      const userReport = await service.report(buyer, {
        entityType: 'USER',
        entityId: seller,
        reason: 'HARASSMENT',
      });
      await service.decide(admin, 'REPORT', userReport.id, { action: 'BAN_USER' });
      expect(await auth.api.getSession({ headers })).toBeNull();
      expect(await db.session.count({ where: { userId: seller } })).toBe(0);
      await expect(auth.api.signInEmail({ body: { email, password } })).rejects.toThrow(
        'suspended',
      );
      expect(gateway.disconnectUser).toHaveBeenCalledWith(seller);
      const appeal = await service.appeal({ email, details: 'Please review the suspension.' });
      expect((await service.appeals()).some((row) => row.id === appeal.id)).toBe(true);
      await service.reviewAppeal(admin, appeal.id);
      expect((await service.appeals()).some((row) => row.id === appeal.id)).toBe(false);
    }, 60_000);

    it('limits a reporter to twenty submissions even when two requests race', async () => {
      const input = { entityType: 'USER' as const, entityId: buyer, reason: 'SPAM' as const };
      for (let i = 0; i < 19; i++) await service.report(other, input);
      const results = await Promise.allSettled([
        service.report(other, input),
        service.report(other, input),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((result) => result.status === 'rejected')).toMatchObject({
        reason: { status: 429 },
      });
      expect(await db.report.count({ where: { reporterId: other } })).toBe(20);
    }, 60_000);
  },
);
