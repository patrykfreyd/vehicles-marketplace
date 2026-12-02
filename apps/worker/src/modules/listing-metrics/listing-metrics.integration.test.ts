import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import {
  DAY_MS,
  HOUR_MS,
  IMPRESSION_DATES,
  db,
  impressionKey,
  utcDay,
} from '@vehicles-marketplace/db';
import { flushImpressions, snapshotMarket } from './listing-metrics.processor';

describe.skipIf(process.env.WORKER_TEST_HAS_REAL_INFRA !== 'true')(
  'nightly listing metrics with Postgres and Redis',
  () => {
    const id = `test-metrics-${randomUUID()}`;
    let redis: Redis;
    let today: number;
    const marketDate = new Date('2000-01-23T00:00:00Z');

    beforeAll(async () => {
      redis = new Redis(process.env.REDIS_URL!);
      const [seconds] = await redis.time();
      today = utcDay(Number(seconds) * 1_000);
      await db.user.create({ data: { id, email: `${id}@example.test` } });
      await db.make.create({ data: { id, name: id } });
      await db.model.create({ data: { id, makeId: id, name: 'Fixture' } });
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
      await db.vehicle.create({
        data: { id, ownerId: id, derivativeId: id, registration: 'AB12CDE', mileageMiles: 100 },
      });
      await db.listing.create({
        data: { id, sellerId: id, vehicleId: id, status: 'LIVE', pricePence: 123_000 },
      });
    });

    afterAll(async () => {
      await db.listing.deleteMany({ where: { id } });
      await db.vehicle.deleteMany({ where: { id } });
      await db.derivative.deleteMany({ where: { id } });
      await db.generation.deleteMany({ where: { id } });
      await db.model.deleteMany({ where: { id } });
      await db.make.deleteMany({ where: { id } });
      await db.user.deleteMany({ where: { id } });
      await db.marketSnapshotDaily.deleteMany({ where: { date: marketDate } });
      await db.marketSnapshotRun.deleteMany({ where: { date: marketDate } });
      redis?.disconnect();
    });

    it('persists both surfaces and each hour without double counting on replay or replacing views', async () => {
      const day = today - DAY_MS;
      const date = new Date(day);
      const data = {
        [`${id}:11:search`]: 14_820,
        [`${id}:11:feed`]: 4_219,
        [`${id}:12:search`]: 1,
      };
      await db.listingMetricsDaily.create({ data: { id, listingId: id, date, views: 1382 } });
      await db.listingMetricsHourly.create({
        data: { listingId: id, hour: new Date(day + 11 * HOUR_MS), views: 1 },
      });

      for (let attempt = 0; attempt < 2; attempt++) {
        await redis.multi().hset(impressionKey(day), data).zadd(IMPRESSION_DATES, day, day).exec();
        await flushImpressions(redis, today);
        expect(
          await db.listingMetricsDaily.findUniqueOrThrow({
            where: { listingId_date: { listingId: id, date } },
          }),
        ).toMatchObject({ searchImpressions: 14821, feedImpressions: 4219, views: 1382 });
        expect(
          await db.listingMetricsHourly.findMany({
            where: { listingId: id },
            orderBy: { hour: 'asc' },
          }),
        ).toMatchObject([
          { searchImpressions: 14820, feedImpressions: 4219, views: 1 },
          { searchImpressions: 1, feedImpressions: 0, views: 0 },
        ]);
        expect(await redis.zscore(IMPRESSION_DATES, day)).toBeNull();
      }
    });

    it('records live market membership, count and median once per day', async () => {
      await snapshotMarket(marketDate);
      await db.listing.update({ where: { id }, data: { pricePence: 99_000 } });
      await snapshotMarket(marketDate);
      expect(
        await db.marketSnapshotDaily.findUniqueOrThrow({
          where: { derivativeId_date: { derivativeId: id, date: marketDate } },
        }),
      ).toMatchObject({
        liveListingCount: 1,
        medianPricePence: 123_000,
        listings: [{ id, pricePence: 123_000, mileageMiles: 100, year: null }],
      });
    });
  },
);
