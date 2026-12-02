import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NOTIFICATIONS_QUEUE, type Env } from '@vehicles-marketplace/config';
import type { Queue } from 'bullmq';
import Redis from 'ioredis';
import {
  DAY_MS,
  HOUR_MS,
  IMPRESSION_DATES,
  Prisma,
  dailyMetricsId,
  db,
  impressionKey,
  utcDay,
} from '@vehicles-marketplace/db';

export const LISTING_METRICS_QUEUE = 'listing-metrics';

type ImpressionCounts = { search: number; feed: number };

export async function flushImpressions(redis: Redis, today: number) {
  const days = await redis.zrangebyscore(IMPRESSION_DATES, '-inf', `(${today}`);
  for (const day of days.map(Number)) {
    // The writer chooses its bucket using Redis TIME. Closed days are immutable.
    const fields = await redis.hgetall(impressionKey(day));
    const listings = new Map<string, Map<number, ImpressionCounts>>();
    for (const [field, value] of Object.entries(fields)) {
      const [id, offset, surface] = field.split(':') as [string, string, keyof ImpressionCounts];
      const hours = listings.get(id) ?? new Map<number, ImpressionCounts>();
      const hour = day + Number(offset) * HOUR_MS;
      const counts = hours.get(hour) ?? { search: 0, feed: 0 };
      counts[surface] = Number(value);
      hours.set(hour, counts);
      listings.set(id, hours);
    }

    const entries = [...listings.entries()].sort(([a], [b]) => a.localeCompare(b));
    for (let offset = 0; offset < entries.length; offset += 100) {
      const chunk = entries.slice(offset, offset + 100);
      const daily = chunk.map(([id, hours]) => {
        const counts = [...hours.values()];
        return Prisma.sql`(
          ${dailyMetricsId(id, day)}, ${id}, ${new Date(day)}::date,
          ${counts.reduce((sum, hour) => sum + hour.search, 0)}::int,
          ${counts.reduce((sum, hour) => sum + hour.feed, 0)}::int
        )`;
      });
      const hourly = chunk.flatMap(([id, hours]) =>
        [...hours].map(
          ([hour, counts]) =>
            Prisma.sql`(${id}, ${new Date(hour)}::timestamp, ${counts.search}::int, ${counts.feed}::int)`,
        ),
      );
      // Set absolute impression counts on replay. The view counters have a separate writer.
      await db.$transaction([
        db.$executeRaw`
          INSERT INTO listing_metrics_daily (id, listing_id, date, search_impressions, feed_impressions)
          SELECT metrics.* FROM (VALUES ${Prisma.join(daily)})
            AS metrics(id, listing_id, date, search_impressions, feed_impressions)
          JOIN listings ON listings.id = metrics.listing_id
          ORDER BY metrics.listing_id
          ON CONFLICT (listing_id, date) DO UPDATE SET
            search_impressions = EXCLUDED.search_impressions,
            feed_impressions = EXCLUDED.feed_impressions
        `,
        db.$executeRaw`
          INSERT INTO listing_metrics_hourly (listing_id, hour, search_impressions, feed_impressions)
          SELECT metrics.* FROM (VALUES ${Prisma.join(hourly)})
            AS metrics(listing_id, hour, search_impressions, feed_impressions)
          JOIN listings ON listings.id = metrics.listing_id
          ORDER BY metrics.listing_id, metrics.hour
          ON CONFLICT (listing_id, hour) DO UPDATE SET
            search_impressions = EXCLUDED.search_impressions,
            feed_impressions = EXCLUDED.feed_impressions
        `,
      ]);
    }
    await redis.multi().del(impressionKey(day)).zrem(IMPRESSION_DATES, day).exec();
  }
}

export async function snapshotMarket(date: Date) {
  await db.$transaction(async (tx) => {
    const run = await tx.marketSnapshotRun.createMany({ data: { date }, skipDuplicates: true });
    if (!run.count) return;
    await tx.$executeRaw`
      INSERT INTO market_snapshots_daily
        (id, derivative_id, date, live_listing_count, median_price_pence, listings)
      SELECT derivatives.id || ':' || (${date}::date)::text, derivatives.id, ${date}::date,
        COUNT(*)::int, ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY l.price_pence))::int,
        jsonb_agg(jsonb_build_object(
          'id', l.id, 'pricePence', l.price_pence, 'mileageMiles', v.mileage_miles,
          'year', EXTRACT(YEAR FROM v.first_registered_at)::int
        ) ORDER BY l.id)
      FROM listings l
      JOIN vehicles v ON v.id = l.vehicle_id
      JOIN derivatives ON derivatives.id = v.derivative_id
      WHERE l.status IN ('LIVE', 'RESERVED') AND l.price_pence > 0
        AND derivatives.status = 'APPROVED'
      GROUP BY derivatives.id
    `;
  });
}

@Processor(LISTING_METRICS_QUEUE)
export class ListingMetricsProcessor extends WorkerHost implements OnModuleInit, OnModuleDestroy {
  private readonly redis: Redis;

  constructor(
    @InjectQueue(LISTING_METRICS_QUEUE) private readonly queue: Queue,
    config: ConfigService<Env, true>,
    @Optional() @InjectQueue(NOTIFICATIONS_QUEUE) private readonly notificationsQueue?: Queue,
  ) {
    super();
    this.redis = new Redis(config.get('REDIS_URL', { infer: true }), { lazyConnect: true });
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'nightly-listing-metrics',
      { pattern: '5 0 * * *', tz: 'UTC' },
      {
        name: 'roll-up',
        data: {},
        opts: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 30_000 },
          removeOnComplete: 10,
          removeOnFail: 20,
        },
      },
    );
  }

  async process() {
    const [seconds] = await this.redis.time();
    const today = utcDay(Number(seconds) * 1000);
    await flushImpressions(this.redis, today);
    await snapshotMarket(new Date(today));
    await db.listingMetricsHourly.deleteMany({ where: { hour: { lt: new Date(today - DAY_MS) } } });
    await this.notificationsQueue?.add(
      'nightly-alerts',
      { day: new Date(today).toISOString() },
      {
        jobId: `notification-alerts-${today}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: 14,
        removeOnFail: 20,
      },
    );
  }
}
