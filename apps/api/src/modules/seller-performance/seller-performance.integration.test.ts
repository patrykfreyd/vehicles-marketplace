import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DAY_MS,
  HOUR_MS,
  IMPRESSION_DATES,
  db,
  impressionKey,
  utcDay,
} from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import type { StorageService } from '@vehicles-marketplace/storage';
import type { Queue } from 'bullmq';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import { FakePostcodeGeocoder } from '../listings/geocoding/postcode-geocoder.fake';
import { ListingsService } from '../listings/listings.service';
import type { ImageProcessingJobData } from '../media/media.constants';
import { MediaService } from '../media/media.service';
import { PricingService } from '../pricing/pricing.service';
import { SavedService } from '../saved/saved.service';
import { SearchService } from '../search/search.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { ImpressionsService } from './impressions.service';
import { SellerCoachService } from './seller-coach.service';
import { SellerMetricsService } from './seller-metrics.service';
import { SellerPerformanceService } from './seller-performance.service';

const ready = process.env.API_TEST_HAS_REAL_DB === 'true' && Boolean(process.env.REDIS_URL);
describe.skipIf(!ready)('seller performance with Postgres and Redis', () => {
  const id = `test-performance-${randomUUID()}`;
  const buyers = Array.from({ length: 214 }, (_, index) => `${id}-buyer-${index}`);
  const firstBuyer = buyers[0]!;
  const registration = new Date('2020-05-01T00:00:00Z');
  const peers = Array.from({ length: 39 }, (_, index) => ({
    id: `${id}-peer-${index}`,
    pricePence: 1_000_000 + index * 10_000,
    mileageMiles: index < 7 ? 41_000 : 43_000,
    status: index === 38 ? ('SOLD' as const) : ('LIVE' as const),
  }));
  let redis: Redis;
  let day: number;
  let impressions: ImpressionsService;
  let performance: SellerPerformanceService;
  let pricing: PricingService;
  let coach: SellerCoachService;
  let saved: SavedService;
  let snapshotDate: Date;
  let createdSnapshotRun: boolean;
  let updatedAt: Date;

  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL!);
    const [seconds] = await redis.time();
    day = utcDay(Number(seconds) * 1_000);
    snapshotDate = new Date(day - DAY_MS);
    const storage = { getUrl: (path: string) => path } as StorageService;
    const search = new SearchService(storage);
    const listings = new ListingsService(new VehiclesService(), new FakePostcodeGeocoder());
    const media = new MediaService(listings, {} as Queue<ImageProcessingJobData>, storage);
    impressions = new ImpressionsService(redis);
    const metrics = new SellerMetricsService(impressions);
    pricing = new PricingService(search);
    performance = new SellerPerformanceService(pricing, media, metrics);
    coach = new SellerCoachService(performance, metrics, new ConfigService<Env, true>());
    saved = new SavedService(search);

    await db.user.createMany({
      data: [id, ...buyers].map((userId) => ({
        id: userId,
        email: `${userId}@example.test`,
      })),
    });
    await db.make.create({ data: { id, name: id } });
    await db.model.create({ data: { id, makeId: id, name: 'Performance fixture' } });
    await db.generation.create({
      data: { id, modelId: id, code: 'P23', productionStartYear: 2019 },
    });
    await db.derivative.create({
      data: {
        id,
        generationId: id,
        name: '2.0',
        status: 'APPROVED',
        bodyStyle: 'SALOON',
        fuel: 'PETROL',
        drivetrain: 'RWD',
      },
    });
    await db.vehicle.createMany({
      data: [{ id, mileageMiles: 42_000 }, ...peers].map(({ id: vehicleId, mileageMiles }) => ({
        id: vehicleId,
        derivativeId: id,
        ownerId: id,
        registration: 'AB12CDE',
        mileageMiles,
        firstRegisteredAt: registration,
      })),
    });
    await db.listing.create({
      data: {
        id,
        sellerId: id,
        vehicleId: id,
        title: 'Performance advert',
        status: 'LIVE',
        pricePence: 1_160_000,
        viewCount: 1380,
        publishedAt: new Date(day - 11 * DAY_MS),
      },
    });
    await db.listing.createMany({
      data: peers.map((peer) => ({
        id: peer.id,
        sellerId: id,
        vehicleId: peer.id,
        status: peer.status,
        pricePence: peer.pricePence,
        publishedAt: new Date(day - 23 * DAY_MS),
        soldPricePence: peer.status === 'SOLD' ? peer.pricePence : null,
      })),
    });
    await db.listingMetricsDaily.createMany({
      data: [
        {
          id,
          listingId: id,
          date: snapshotDate,
          searchImpressions: 14_820,
          feedImpressions: 4_218,
          views: 1380,
          likes: 2,
          watchlists: 1,
        },
        {
          id: peers[0]!.id,
          listingId: peers[0]!.id,
          date: snapshotDate,
          searchImpressions: 1000,
          views: 150,
        },
      ],
    });
    await db.like.createMany({
      data: buyers.map((userId) => ({ id: userId, userId, listingId: id })),
    });
    await db.watchlist.createMany({
      data: buyers.slice(0, 79).map((userId) => ({ id: userId, userId, listingId: id })),
    });
    await db.listingPriceHistory.createMany({
      data: [
        { id, listingId: id, pricePence: 1_210_000, changedAt: new Date(day - 11 * DAY_MS) },
        { id: `${id}-price-drop`, listingId: id, pricePence: 1_160_000, changedAt: snapshotDate },
      ],
    });
    createdSnapshotRun = Boolean(
      (
        await db.marketSnapshotRun.createMany({
          data: { date: snapshotDate },
          skipDuplicates: true,
        })
      ).count,
    );
    await db.marketSnapshotDaily.create({
      data: {
        id,
        derivativeId: id,
        date: snapshotDate,
        liveListingCount: 39,
        medianPricePence: 1_200_000,
        listings: [
          ...peers
            .filter((peer) => peer.status === 'LIVE')
            .map((peer, index) => ({
              id: peer.id,
              mileageMiles: peer.mileageMiles,
              pricePence: peer.pricePence + (index < 8 ? 25_000 : 0),
              year: 2020,
            })),
          { id: `${id}-removed`, year: 2020, mileageMiles: 42_000, pricePence: 1_200_000 },
        ],
      },
    });
    updatedAt = (await db.listing.findUniqueOrThrow({ where: { id } })).updatedAt;
    await impressions.record([id, id, 'does-not-exist'], 'search', firstBuyer);
    await impressions.record([id], 'feed');
    await impressions.record([id], 'feed', id);
    await Promise.all([saved.recordView(firstBuyer, id), saved.recordView(undefined, id)]);
    await saved.recordView(id, id);
  }, 60_000);

  afterAll(async () => {
    await db.marketSnapshotDaily.deleteMany({ where: { id } });
    if (createdSnapshotRun)
      await db.marketSnapshotRun.deleteMany({ where: { date: snapshotDate } });
    await db.listing.deleteMany({ where: { sellerId: id } });
    await db.vehicle.deleteMany({ where: { ownerId: id } });
    await db.derivative.deleteMany({ where: { id } });
    await db.generation.deleteMany({ where: { id } });
    await db.model.deleteMany({ where: { id } });
    await db.make.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id: { in: [id, ...buyers] } } });
    if (redis) {
      await redis.hdel(
        impressionKey(day),
        ...Array.from({ length: 24 }, (_, hour) =>
          ['search', 'feed'].map((surface) => `${id}:${hour}:${surface}`),
        ).flat(),
      );
      if ((await redis.hlen(impressionKey(day))) === 0) await redis.zrem(IMPRESSION_DATES, day);
      redis.disconnect();
    }
  }, 30_000);

  it('counts visible-card batches, excludes own activity, and reproduces the funnel across ranges', async () => {
    expect(await redis.zscore(IMPRESSION_DATES, day)).toBe(String(day));

    const updated = await db.listing.findUniqueOrThrow({ where: { id } });
    expect(updated.viewCount).toBe(1382);
    expect(updated.updatedAt).toEqual(updatedAt);
    expect(await db.recentlyViewed.count({ where: { listingId: id } })).toBe(2);
    await expect(performance.funnel(firstBuyer, id, 'lifetime')).rejects.toThrow(
      'Listing not found',
    );
    const funnel = await performance.funnel(id, id, '7d');
    expect(funnel).toMatchObject({
      searchImpressions: 14821,
      feedImpressions: 4219,
      views: 1382,
      likes: 214,
      watchlists: 79,
      messages: 0,
      viewingRequests: 0,
      sold: false,
      priceChanges: [{ changedAt: snapshotDate.toISOString(), changePence: -50_000 }],
    });
    expect(funnel.timeline).toHaveLength(7);
    const hourly = await performance.funnel(id, id, '24h');
    expect(hourly).toMatchObject({ searchImpressions: 1, feedImpressions: 1, views: 2 });
    expect(hourly.timeline).toHaveLength(24);
    expect(Date.parse(hourly.timeline[1]!.start) - Date.parse(hourly.timeline[0]!.start)).toBe(
      HOUR_MS,
    );
    expect((await performance.funnel(id, id, 'lifetime')).views).toBe(1382);
    expect((await performance.funnel(id, peers.at(-1)!.id, '7d')).sold).toBe(true);
  }, 15_000);

  it('uses the valuation comparable set and counts market changes by listing identity', async () => {
    const listing = await performance.ownedListing(id, id);
    const assessment = (await pricing.assess(listing.vehicle, listing.pricePence)).assessment;
    expect(await performance.competitorIntelligence(id, id)).toMatchObject({
      comparableCount: assessment.comparableCount,
      activeComparableCount: 38,
      priceRank: 17,
      mileageRank: 8,
      medianDaysAdvertised: 23,
      daysAdvertised: 11,
      marketMovements: {
        since: snapshotDate.toISOString(),
        pricesReducedCount: 8,
        listingsRemovedCount: 1,
      },
    });
    expect(assessment.comparableCount).toBe(39);
  }, 15_000);

  it('changes only the photo sub-score when photo coverage improves and filters invented AI claims', async () => {
    const before = (await performance.score(id, id)).score;
    await db.media.create({
      data: {
        id,
        listingId: id,
        category: 'EXTERIOR',
        status: 'DONE',
        originalPath: 'photo.jpg',
        position: 0,
      },
    });
    const after = (await performance.score(id, id)).score;
    expect(after.breakdown).toEqual({ ...before.breakdown, photos: 13 });
    expect(before.breakdown.photos).toBe(0);
    expect(after.breakdown.sellerResponsiveness).toBeNull();

    await db.listing.update({
      where: { id },
      data: { description: 'A carefully maintained car.' },
    });
    await db.vehicle.update({
      where: { id },
      data: { serviceHistoryType: 'FULL', tyreCondition: 'GOOD', conditionNotes: 'Good condition' },
    });
    const categories = [
      'EXTERIOR',
      'EXTERIOR',
      'EXTERIOR',
      'INTERIOR',
      'INTERIOR',
      'ENGINE',
    ] as const;
    await db.media.createMany({
      data: categories.map((category, index) => ({
        id: `${id}-photo-${index}`,
        listingId: id,
        category,
        status: 'DONE',
        originalPath: `photo-${index}.jpg`,
        position: index + 1,
      })),
    });
    expect((await performance.score(id, id)).score).toMatchObject({
      total: 84,
      breakdown: { price: 90, photos: 88, description: 100, completeness: 77, engagement: 67 },
    });

    const select = vi.spyOn(VehicleAi.prototype, 'selectCoach').mockResolvedValueOnce({
      diagnosisId: 'Fake fact: 8,000,000 views',
      actionIds: ['ADD_PHOTOS', 'MISSING_ACTION', 'ADD_PHOTOS', 'REVIEW_PRICE'],
    });
    try {
      const result = await coach.coach(id, id);
      expect(result.diagnosis).toBe(
        'Your advert’s view rate is 7.3% over the past 30 days. The median for comparable adverts with impressions is 15%.',
      );
      expect(
        result.recommendations.map(({ actionType, actionTarget }) => [
          actionType,
          actionTarget.path,
        ]),
      ).toEqual([
        ['ADD_PHOTOS', `/api/v1/listings/${id}/media`],
        ['REVIEW_PRICE', `/api/v1/vehicles/${id}/price-simulate`],
      ]);
    } finally {
      select.mockRestore();
    }
  }, 15_000);
});
