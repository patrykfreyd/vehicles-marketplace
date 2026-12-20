import { dealerListingAccess } from '../dealers/dealer-access';
import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import {
  DAY_MS,
  HOUR_MS,
  IMPRESSION_DATES,
  IMPRESSION_KEY_PREFIX,
  db,
  impressionKey,
} from '@vehicles-marketplace/db';
import type { ImpressionSurface } from '@vehicles-marketplace/validation';
import { REDIS } from '../../common/redis/redis.module';

const RECORD_IMPRESSIONS = `
local seconds = tonumber(redis.call('TIME')[1])
local day = math.floor(seconds / 86400) * 86400000
local hour = math.floor(seconds / 3600) % 24
local key = ARGV[1] .. day
redis.call('ZADD', KEYS[1], day, day)
for i = 3, #ARGV do
  redis.call('HINCRBY', key, ARGV[i] .. ':' .. hour .. ':' .. ARGV[2], 1)
end
`;

export interface MetricBucket {
  listingId: string;
  start: number;
  searchImpressions: number;
  feedImpressions: number;
  views: number;
  messages: number;
  viewingRequests: number;
}

@Injectable()
export class ImpressionsService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async record(listingIds: string[], surface: ImpressionSurface, userId?: string) {
    const eligible = await db.listing.findMany({
      where: {
        id: { in: [...new Set(listingIds)] },
        status: { in: ['LIVE', 'RESERVED'] },
        NOT: userId ? dealerListingAccess(userId) : undefined,
        vehicle: { derivative: { status: 'APPROVED' } },
      },
      select: { id: true },
    });
    if (eligible.length)
      await this.redis.eval(
        RECORD_IMPRESSIONS,
        1,
        IMPRESSION_DATES,
        IMPRESSION_KEY_PREFIX,
        surface,
        ...eligible.map(({ id }) => id),
      );
  }

  async metrics(listingIds: string[], since: number, hourly = false): Promise<MetricBucket[]> {
    if (!listingIds.length) return [];
    // Read pending data first. The worker commits to Postgres before removing it from Redis.
    const pending = await this.pending(listingIds, since, hourly);
    const counts = {
      listingId: true,
      searchImpressions: true,
      feedImpressions: true,
      views: true,
    } as const;
    const persisted = hourly
      ? (
          await db.listingMetricsHourly.findMany({
            where: { listingId: { in: listingIds }, hour: { gte: new Date(since) } },
            select: { ...counts, hour: true },
          })
        ).map(({ hour, ...row }) => ({
          ...row,
          start: hour.getTime(),
          messages: 0,
          viewingRequests: 0,
        }))
      : (
          await db.listingMetricsDaily.findMany({
            where: { listingId: { in: listingIds }, date: { gte: new Date(since) } },
            select: { ...counts, date: true, messages: true, viewingRequests: true },
          })
        ).map(({ date, ...row }) => ({ ...row, start: date.getTime() }));

    for (const row of persisted) {
      const key = `${row.listingId}:${row.start}`;
      const live = pending.get(key);
      pending.set(key, {
        ...row,
        searchImpressions: Math.max(row.searchImpressions, live?.searchImpressions ?? 0),
        feedImpressions: Math.max(row.feedImpressions, live?.feedImpressions ?? 0),
      });
    }
    return [...pending.values()];
  }

  private async pending(listingIds: string[], since: number, hourly: boolean) {
    const days = await this.redis.zrangebyscore(
      IMPRESSION_DATES,
      since - (hourly ? DAY_MS : 0),
      '+inf',
    );
    const buckets = new Map<string, MetricBucket>();
    for (const value of days) {
      const day = Number(value);
      const offsets = Array.from({ length: 24 }, (_, index) => index).filter(
        (offset) => !hourly || day + offset * HOUR_MS >= since,
      );
      for (let index = 0; index < listingIds.length; index += 100) {
        const ids = listingIds.slice(index, index + 100);
        const fields = ids.flatMap((id) =>
          offsets.flatMap((offset) => [`${id}:${offset}:search`, `${id}:${offset}:feed`]),
        );
        if (!fields.length) continue;
        const counts = await this.redis.hmget(impressionKey(day), ...fields);
        let position = 0;
        for (const listingId of ids) {
          for (const offset of offsets) {
            const searchImpressions = Number(counts[position++]);
            const feedImpressions = Number(counts[position++]);
            if (!searchImpressions && !feedImpressions) continue;
            const start = hourly ? day + offset * HOUR_MS : day;
            const key = `${listingId}:${start}`;
            const bucket = buckets.get(key) ?? {
              listingId,
              start,
              searchImpressions: 0,
              feedImpressions: 0,
              views: 0,
              messages: 0,
              viewingRequests: 0,
            };
            bucket.searchImpressions += searchImpressions;
            bucket.feedImpressions += feedImpressions;
            buckets.set(key, bucket);
          }
        }
      }
    }
    return buckets;
  }
}
