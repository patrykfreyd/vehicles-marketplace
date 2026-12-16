import { ConfigService } from '@nestjs/config';
import { DAY_MS, db } from '@vehicles-marketplace/db';
import { loadEnv, type Env } from '@vehicles-marketplace/config';
import { LocalStorageService } from '@vehicles-marketplace/storage';
import type { CurrentUser, SellerCoach } from '@vehicles-marketplace/validation';
import type Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EmailService } from '../auth/email/email.service';
import { DiscoverService } from '../discover/discover.service';
import { PersonalizationService } from '../discover/personalization.service';
import { FakePostcodeGeocoder } from '../listings/geocoding/postcode-geocoder.fake';
import { ListingsService } from '../listings/listings.service';
import { PricingService } from '../pricing/pricing.service';
import { SearchService } from '../search/search.service';
import type { SellerCoachService } from '../seller-performance/seller-coach.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { NotificationAlertsService } from './notification-alerts.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationsService } from './notifications.service';

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')('Notifications with Postgres', () => {
  const prefix = 'test-plan24';
  const listingId = `${prefix}-listing`;
  const alternativeId = `${prefix}-alternative`;
  const buyerIds = Array.from({ length: 14 }, (_, index) => `${prefix}-buyer-${index}`);
  const buyerId = buyerIds[0]!;
  const otherId = `${prefix}-other`;
  const seller: CurrentUser = {
    id: `${prefix}-seller`,
    email: `${prefix}-seller@example.com`,
    displayName: 'Seller',
    emailVerified: true,
    isAdmin: false,
  };
  const today = Date.UTC(1999, 0, 15);
  const notification = new NotificationsService();
  const storage = new LocalStorageService({
    uploadRoot: '.data/test-notifications',
    publicUploadUrl: 'https://example.com',
  });
  const search = new SearchService(storage);
  const pricing = new PricingService(search);
  const discover = new DiscoverService(
    search,
    {} as Redis,
    storage,
    pricing,
    new PersonalizationService(),
    notification,
  );
  const listings = new ListingsService(
    new VehiclesService(),
    new FakePostcodeGeocoder(),
    undefined,
    notification,
    pricing,
  );
  const coach: SellerCoach = {
    diagnosis: 'Your advert has received fewer views than comparable adverts.',
    recommendations: [
      {
        text: 'Try a different exterior cover photo.',
        actionType: 'CHANGE_COVER_PHOTO',
        actionTarget: { method: 'POST', path: '/test' },
      },
    ],
  };
  const getCoach = vi.fn().mockResolvedValue(coach);
  const alerts = new NotificationAlertsService(notification, search, pricing, {
    coach: getCoach,
  } as unknown as SellerCoachService);

  beforeAll(async () => {
    await db.user.createMany({
      data: [seller.id, otherId, ...buyerIds].map((id) => ({
        id,
        email: `${id}@example.com`,
        emailVerified: true,
      })),
    });
    await db.make.create({ data: { id: prefix, name: 'Notification Make' } });
    await db.model.create({ data: { id: prefix, name: 'Notification Model', makeId: prefix } });
    await db.generation.create({
      data: { id: prefix, modelId: prefix, code: 'G1', productionStartYear: 2020 },
    });
    await db.derivative.create({
      data: {
        id: prefix,
        generationId: prefix,
        name: 'Derivative',
        bodyStyle: 'COUPE',
        fuel: 'PETROL',
        drivetrain: 'RWD',
        status: 'APPROVED',
      },
    });
    await db.vehicle.createMany({
      data: [listingId, alternativeId].map((id) => ({
        id,
        ownerId: seller.id,
        registration: 'AB12CDE',
        mileageMiles: 25_000,
        firstRegisteredAt: new Date('2021-01-01'),
        derivativeId: prefix,
      })),
    });
    await db.listing.createMany({
      data: [
        {
          id: listingId,
          vehicleId: listingId,
          sellerId: seller.id,
          title: 'Fixture car',
          status: 'LIVE',
          pricePence: 1_000_000,
          publishedAt: new Date(today - 10 * DAY_MS),
        },
        {
          id: alternativeId,
          vehicleId: alternativeId,
          sellerId: seller.id,
          title: 'Alternative car',
          status: 'DRAFT',
          pricePence: 800_000,
        },
      ],
    });
    await db.media.create({
      data: {
        id: prefix,
        listingId: alternativeId,
        originalPath: 'original.jpg',
        largePath: 'large.webp',
        mediumPath: 'medium.webp',
        thumbnailPath: 'thumbnail.webp',
        category: 'EXTERIOR',
        status: 'DONE',
      },
    });
  });

  afterAll(async () => {
    await db.marketSnapshotDaily.deleteMany({ where: { derivativeId: prefix } });
    await db.marketSnapshotRun.deleteMany({
      where: { date: { in: [new Date(today - DAY_MS), new Date(today)] } },
    });
    await db.listing.deleteMany({ where: { id: { in: [listingId, alternativeId] } } });
    await db.vehicle.deleteMany({ where: { id: { in: [listingId, alternativeId] } } });
    await db.derivative.deleteMany({ where: { id: prefix } });
    await db.generation.deleteMany({ where: { id: prefix } });
    await db.model.deleteMany({ where: { id: prefix } });
    await db.make.deleteMany({ where: { id: prefix } });
    await db.user.deleteMany({ where: { id: { in: [seller.id, otherId, ...buyerIds] } } });
  });

  it('batches watchlist adds, supports a custom time and sends subsequent adds instantly', async () => {
    expect(await notification.schedule(seller.id)).toEqual({
      cadence: 'DAILY',
      time: '17:00',
      timeZone: 'Europe/London',
    });
    for (const id of buyerIds) await discover.save(id, listingId, 'watch', true);
    await discover.save(buyerId, listingId, 'watch', true);
    expect(await notification.unread(seller.id)).toBe(0);
    expect(await db.notificationDigestEvent.count({ where: { userId: seller.id } })).toBe(14);

    await notification.updateSchedule(seller.id, {
      cadence: 'DAILY',
      time: '09:25',
      timeZone: 'America/New_York',
    });
    const event = await db.notificationDigestEvent.findFirstOrThrow({
      where: { userId: seller.id },
    });
    const local = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/New_York',
    });
    expect(local.format(event.deliverAt)).toBe('09:25');
    const afterDeadline = new Date(event.deliverAt.getTime() + 1);
    await Promise.all([
      notification.flushDigests(afterDeadline),
      notification.flushDigests(afterDeadline),
    ]);
    const daily = await notification.list(seller.id);
    expect(daily.items).toHaveLength(1);
    expect(daily.items[0]?.payload?.count).toBe(14);
    expect(daily.unreadCount).toBe(1);

    await notification.updateSchedule(seller.id, {
      cadence: 'INSTANT',
      time: '09:25',
      timeZone: 'America/New_York',
    });
    await discover.save(otherId, listingId, 'watch', true);
    expect(await notification.unread(seller.id)).toBe(2);
    await discover.save(otherId, listingId, 'watch', false);

    await notification.updatePreference(seller.id, {
      type: 'NEW_WATCHLIST_DIGEST',
      inAppEnabled: false,
      pushEnabled: false,
      emailEnabled: true,
    });
    await discover.save(otherId, listingId, 'watch', true);
    expect(await notification.unread(seller.id)).toBe(2);
    expect(
      await db.notificationDelivery.count({
        where: {
          channel: 'EMAIL',
          notification: { userId: seller.id, type: 'NEW_WATCHLIST_DIGEST' },
        },
      }),
    ).toBe(1);
    await discover.save(otherId, listingId, 'watch', false);
  });

  it('routes price changes to watchers with independent channels and unread state', async () => {
    await db.deviceToken.createMany({
      data: [buyerId, buyerIds[1]!].map((userId, index) => ({
        userId,
        token: `ExpoPushToken[test-plan24-${index}]`,
        platform: 'ios',
      })),
    });
    await notification.updatePreference(buyerId, {
      type: 'PRICE_REDUCTION',
      inAppEnabled: true,
      pushEnabled: false,
      emailEnabled: true,
    });
    await listings.update(seller, listingId, { pricePence: 950_000 });
    const rows = await db.notification.findMany({ where: { listingId, type: 'PRICE_REDUCTION' } });
    expect(rows.map(({ userId }) => userId).sort()).toEqual([...buyerIds].sort());
    const item = rows.find(({ userId }) => userId === buyerId)!;
    expect((await notification.read(otherId, item.id)).unreadCount).toBe(0);
    expect(await notification.unread(buyerId)).toBe(1);
    expect((await notification.read(buyerId, item.id)).unreadCount).toBe(0);

    const email = vi.fn().mockResolvedValue(undefined);
    const push = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ data: { status: 'ok', id: 'ticket' } })));
    vi.stubGlobal('fetch', push);
    try {
      const config = new ConfigService<Env, true>(
        loadEnv({
          ...process.env,
          AUTH_SECRET: 'test-notification-secret',
          REDIS_URL: 'redis://localhost:6379',
        }),
      );
      await new NotificationDeliveryService(
        notification,
        { sendNotificationEmail: email } as unknown as EmailService,
        config,
      ).dispatch();
      expect(email).toHaveBeenCalledWith(
        `${buyerId}@example.com`,
        item.title,
        item.body,
        expect.stringContaining(listingId),
      );
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0]?.[1]?.body).toContain('ExpoPushToken[test-plan24-1]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('deduplicates matching, alerts on alternatives, reuses coach copy and announces sold status', async () => {
    await db.listing.update({ where: { id: alternativeId }, data: { sellerId: otherId } });
    await listings.updateStatus({ ...seller, id: otherId }, alternativeId, 'LIVE');
    expect(
      await db.notification.count({ where: { type: 'NEW_ALTERNATIVE', listingId: alternativeId } }),
    ).toBe(14);

    await db.savedSearch.create({
      data: {
        id: prefix,
        userId: buyerId,
        name: 'My test search',
        filters: { derivativeIds: [prefix], pageSize: 1 },
      },
    });
    await alerts.savedSearchMatches();
    await alerts.savedSearchMatches();
    expect(await db.savedSearchMatch.count({ where: { savedSearchId: prefix } })).toBe(2);
    expect(await db.notification.count({ where: { userId: buyerId, type: 'NEW_MATCH' } })).toBe(2);

    await db.listingMetricsDaily.create({
      data: { id: prefix, listingId, date: new Date(today - DAY_MS), views: 30 },
    });
    await db.marketSnapshotRun.create({ data: { date: new Date(today - DAY_MS) } });
    await db.marketSnapshotDaily.createMany({
      data: [today - DAY_MS, today].map((time) => ({
        id: `${prefix}-${time}`,
        derivativeId: prefix,
        date: new Date(time),
        liveListingCount: 1,
        medianPricePence: 800_000,
        listings: [
          {
            id: alternativeId,
            pricePence: time === today ? 800_000 : 850_000,
            year: 2021,
            mileageMiles: 25_000,
          },
        ],
      })),
    });
    await alerts.nightly(new Date(today));
    await alerts.nightly(new Date(today));
    const sellerItems = (await notification.list(seller.id)).items;
    expect(sellerItems.find(({ type }) => type === 'NO_ENQUIRY_REMINDER')?.body).toBe(
      `${coach.diagnosis}\n${coach.recommendations[0]!.text}`,
    );
    expect(getCoach).toHaveBeenCalledExactlyOnceWith(seller.id, listingId);
    expect(sellerItems.filter(({ type }) => type === 'TRAFFIC_SPIKE')).toHaveLength(1);
    expect(sellerItems.filter(({ type }) => type === 'COMPETITOR_PRICE_DROP')).toHaveLength(1);
    expect(await db.notification.count({ where: { listingId, type: 'HIGH_INTEREST' } })).toBe(14);

    await db.listingMetricsDaily.create({
      data: { id: `${prefix}-next-day`, listingId, date: new Date(today), views: 40 },
    });
    await alerts.nightly(new Date(today + DAY_MS));
    expect(await db.notification.count({ where: { listingId, type: 'HIGH_INTEREST' } })).toBe(14);

    await listings.updateStatus(seller, listingId, 'SOLD');
    expect(await db.notification.count({ where: { listingId, type: 'AVAILABILITY_SOLD' } })).toBe(
      14,
    );
  });
});
