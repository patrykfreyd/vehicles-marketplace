import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, utcDay, DAY_MS } from '@vehicles-marketplace/db';
import Redis from 'ioredis';
import type { Queue } from 'bullmq';
import { MediaService } from '../media/media.service';
import { PricingService } from '../pricing/pricing.service';
import { SearchService } from '../search/search.service';
import { ImpressionsService } from '../seller-performance/impressions.service';
import { SellerMetricsService } from '../seller-performance/seller-metrics.service';
import { SellerPerformanceService } from '../seller-performance/seller-performance.service';
import type { Env } from '@vehicles-marketplace/config';
import type { StorageService } from '@vehicles-marketplace/storage';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import type { EmailService } from '../auth/email/email.service';
import { ConversationsService } from '../conversations/conversations.service';
import type { ConversationsGateway } from '../conversations/conversations.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { ModerationService } from '../moderation/moderation.service';
import { ListingsService } from '../listings/listings.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { FakePostcodeGeocoder } from '../listings/geocoding/postcode-geocoder.fake';
import { CompaniesHouseService } from './companies-house.service';
import { DealersService, publicDealer } from './dealers.service';
import { ReviewsService } from './reviews.service';
import { bottomQuartile, DealerPerformanceService } from './dealer-performance.service';
import { parseDealerCsv } from './bulk-upload.service';

describe('dealer validation and ranking', () => {
  it('parses quoted fields and preserves malformed rows', () => {
    const rows = parseDealerCsv(
      'registration,mileageMiles,pricePence,title\r\nYA22GZX,12000,1200000,"BMW, Coupe"\r\nNF00TFD,0,100\r\n',
    );
    expect(rows[0]?.fields.title).toBe('BMW, Coupe');
    expect(rows[1]?.malformed).toBe(true);
    expect(() => parseDealerCsv('registration\nAB12CDE')).toThrow();
  });
  it('selects the bottom quartile and excludes listings with no impressions', () => {
    expect([
      ...bottomQuartile([0.1, 0.2, 0.3, 0.4, null].map((ctr, i) => ({ id: String(i), ctr }))),
    ]).toEqual(['0']);
    expect(
      bottomQuartile([
        { id: 'a', ctr: 0.1 },
        { id: 'b', ctr: 0.1 },
      ]).size,
    ).toBe(0);
  });
});

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')(
  'Dealer workflows with Postgres',
  () => {
    const prefix = 'dealer-test-' + randomUUID();
    const [owner, manager, staff, buyer, outsider] = [
      'owner',
      'manager',
      'staff',
      'buyer',
      'outsider',
    ].map((role) => prefix + role) as [string, string, string, string, string];
    const users = [owner, manager, staff, buyer, outsider];
    const user = (id: string): CurrentUser => ({
      id,
      email: id + '@example.test',
      emailVerified: true,
      displayName: id,
      isAdmin: false,
    });
    const config = new ConfigService<Env, true>({
      COMPANIES_HOUSE_API_KEY: 'fixture-key',
      APP_URL: 'http://localhost:3000',
    });
    const gateway = {
      disconnectPair: vi.fn(),
      disconnectUser: vi.fn(),
      emit: vi.fn(),
      bothConnected: () => false,
    } as unknown as ConversationsGateway;
    const notifications = new NotificationsService();
    const dealerService = new DealersService(
      new CompaniesHouseService(config),
      gateway,
      { sendNotificationEmail: vi.fn().mockResolvedValue(undefined) } as unknown as EmailService,
      config,
    );
    const conversations = new ConversationsService({} as StorageService, notifications, gateway);
    const vehicles = new VehiclesService();
    const listings = new ListingsService(vehicles, new FakePostcodeGeocoder());
    const reviews = new ReviewsService();
    const moderation = new ModerationService(notifications, gateway);
    let dealerId: string;

    beforeAll(async () => {
      await db.user.createMany({
        data: users.map((id) => ({ id, email: user(id).email, emailVerified: true })),
      });
      dealerId = (await dealerService.create(user(owner), { businessName: 'Fixture Motors Ltd' }))
        .id;
      await db.vehicle.create({
        data: { id: prefix, ownerId: owner, registration: 'YA22GZX', mileageMiles: 10000 },
      });
      await db.listing.create({
        data: {
          id: prefix,
          sellerId: owner,
          dealerId,
          vehicleId: prefix,
          status: 'LIVE',
          pricePence: 1000000,
        },
      });
    });
    afterAll(async () => {
      await db.report.deleteMany({ where: { reporterId: { in: users } } });
      await db.moderationAction.deleteMany({ where: { moderatorId: { in: users } } });
      await db.message.deleteMany({ where: { conversation: { listingId: prefix } } });
      await db.conversation.deleteMany({ where: { listingId: prefix } });
      await db.listing.deleteMany({ where: { id: prefix } });
      await db.vehicle.deleteMany({ where: { id: prefix } });
      await db.dealer.deleteMany({ where: { id: dealerId } });
      await db.user.deleteMany({ where: { id: { in: users } } });
    });

    it('enforces role hierarchy and shared listing and conversation access', async () => {
      const managerInvite = await dealerService.invite(dealerId, owner, {
        email: user(manager).email,
        role: 'MANAGER',
      });
      await dealerService.accept(user(manager), managerInvite.id);
      await expect(
        dealerService.invite(dealerId, manager, { email: user(staff).email, role: 'MANAGER' }),
      ).rejects.toThrow();
      const staffInvite = await dealerService.invite(dealerId, manager, {
        email: user(staff).email,
        role: 'STAFF',
      });
      await dealerService.accept(user(staff), staffInvite.id);
      await expect(
        dealerService.invite(dealerId, staff, { email: user(outsider).email, role: 'STAFF' }),
      ).rejects.toThrow();
      for (const member of [owner, manager, staff]) {
        expect((await dealerService.inventory(dealerId, member, 1)).items[0]?.id).toBe(prefix);
        expect((await listings.requireOwnedListingForMutation(prefix, user(member))).id).toBe(
          prefix,
        );
        expect((await vehicles.requireOwnedVehicle(prefix, user(member))).id).toBe(prefix);
      }
      const conversation = await conversations.start(buyer, prefix);
      await conversations.send(buyer, conversation.id, 'Is this vehicle available?');
      for (const member of [owner, manager, staff]) {
        expect((await conversations.list(member)).some((row) => row.id === conversation.id)).toBe(
          true,
        );
        await conversations.send(member, conversation.id, 'Yes, available.');
      }
      expect((await conversations.history(manager, conversation.id)).items).toHaveLength(4);
      await expect(conversations.history(outsider, conversation.id)).rejects.toThrow();
      await dealerService.manageStaff(dealerId, manager, staff);
      await expect(listings.requireOwnedListingForMutation(prefix, user(staff))).rejects.toThrow();
      await expect(conversations.history(staff, conversation.id)).rejects.toThrow();
    });

    it.skipIf(!process.env.REDIS_URL)(
      'rolls up the actual stock metrics and identifies low CTR and high asking price',
      async () => {
        const redis = new Redis(process.env.REDIS_URL!);
        const extraIds = [prefix + '-perf1', prefix + '-perf2', prefix + '-perf3'];
        try {
          await db.make.create({ data: { id: prefix, name: prefix } });
          await db.model.create({ data: { id: prefix, makeId: prefix, name: 'Fixture model' } });
          await db.generation.create({
            data: { id: prefix, modelId: prefix, code: 'Fixture', productionStartYear: 2020 },
          });
          await db.derivative.create({
            data: {
              id: prefix,
              generationId: prefix,
              name: 'Fixture derivative',
              status: 'APPROVED',
              bodyStyle: 'SALOON',
              fuel: 'PETROL',
              drivetrain: 'RWD',
            },
          });
          await db.vehicle.update({ where: { id: prefix }, data: { derivativeId: prefix } });
          await db.listing.update({ where: { id: prefix }, data: { pricePence: 5000000 } });
          for (const [index, id] of extraIds.entries()) {
            await db.vehicle.create({
              data: {
                id,
                ownerId: owner,
                registration: 'AB20XYZ',
                mileageMiles: 10000,
                derivativeId: prefix,
              },
            });
            await db.listing.create({
              data: {
                id,
                sellerId: owner,
                dealerId,
                vehicleId: id,
                status: 'LIVE',
                pricePence: 1000000 + index * 100000,
              },
            });
          }
          const date = new Date(utcDay(Date.now()) - DAY_MS);
          await db.listingMetricsDaily.createMany({
            data: [prefix, ...extraIds].map((listingId, index) => ({
              id: listingId + '-metrics',
              listingId,
              date,
              searchImpressions: 100,
              views: (index + 1) * 10,
              messages: index,
            })),
          });
          const storage = { getUrl: (path: string) => path } as StorageService;
          const metrics = new SellerMetricsService(new ImpressionsService(redis));
          const sellerPerformance = new SellerPerformanceService(
            new PricingService(new SearchService(storage)),
            new MediaService(listings, {} as Queue, storage),
            metrics,
          );
          const service = new DealerPerformanceService(
            sellerPerformance,
            metrics,
            new ConfigService<Env, true>({
              APP_ENV: 'test',
              OPENAI_API_KEY: '',
              OPENAI_DETAIL_MODEL: 'gpt-4o-mini',
            }),
          );
          const rollup = await service.rollup(dealerId, manager);
          expect(rollup.impressions).toBe(400);
          expect(rollup.views).toBe(100);
          expect(rollup.enquiries).toBeGreaterThanOrEqual(6);
          expect(rollup.listings.find((row) => row.id === prefix)).toMatchObject({
            underperforming: true,
            overpriced: true,
            missingPhotos: true,
            ctr: 0.1,
          });
        } finally {
          await db.listingMetricsDaily.deleteMany({
            where: { id: { in: [prefix, ...extraIds].map((id) => id + '-metrics') } },
          });
          await db.listing.deleteMany({ where: { id: { in: extraIds } } });
          await db.vehicle.deleteMany({ where: { id: { in: extraIds } } });
          await db.vehicle.update({ where: { id: prefix }, data: { derivativeId: null } });
          await db.listing.update({ where: { id: prefix }, data: { pricePence: 1000000 } });
          await db.derivative.deleteMany({ where: { id: prefix } });
          await db.generation.deleteMany({ where: { id: prefix } });
          await db.model.deleteMany({ where: { id: prefix } });
          await db.make.deleteMany({ where: { id: prefix } });
          redis.disconnect();
        }
      },
      60000,
    );

    it('verifies a matching active company and rejects a mismatch', async () => {
      const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            company_name: 'Different Company',
            company_number: '87654321',
            company_status: 'active',
          }),
        ),
      );
      try {
        await expect(dealerService.verify(dealerId, owner, '87654321')).rejects.toThrow();
        fetch.mockResolvedValue(
          new Response(
            JSON.stringify({
              company_name: 'FIXTURE MOTORS LTD',
              company_number: '87654321',
              company_status: 'active',
            }),
          ),
        );
        expect((await dealerService.verify(dealerId, owner, '87654321')).verifiedAt).toBeTruthy();
      } finally {
        fetch.mockRestore();
      }
    });

    it('supports review editing, replies, helpful votes and moderated rating removal', async () => {
      await expect(reviews.save(dealerId, owner, { rating: 5 })).rejects.toThrow();
      const review = await reviews.save(dealerId, buyer, {
        rating: 4,
        title: 'Great help',
        comment: 'Quick response',
      });
      await reviews.save(dealerId, buyer, { rating: 5, title: 'Great help', comment: 'Updated' });
      await reviews.reply(dealerId, owner, review.id, 'Thank you');
      await reviews.helpful(dealerId, outsider, review.id, true);
      await reviews.helpful(dealerId, outsider, review.id, true);
      expect((await reviews.list(dealerId, outsider, 1)).items[0]).toMatchObject({
        rating: 5,
        reply: 'Thank you',
        helpfulCount: 1,
      });
      expect(await publicDealer(dealerId)).toMatchObject({ reviewCount: 1, rating: 5 });
      const report = await moderation.report(outsider, {
        entityType: 'REVIEW',
        entityId: review.id,
        reason: 'SPAM',
      });
      expect(
        (await moderation.queue({ entityType: 'REVIEW', page: 1 })).items.some(
          (row) => row.id === report.id,
        ),
      ).toBe(true);
      await moderation.decide(owner, 'REPORT', report.id, { action: 'HIDE_REVIEW' });
      expect(await publicDealer(dealerId)).toMatchObject({ reviewCount: 0, rating: null });
      expect((await reviews.list(dealerId, outsider, 1)).items).toHaveLength(0);
      await expect(reviews.save(dealerId, buyer, { rating: 5 })).rejects.toThrow();
    });
  },
);
