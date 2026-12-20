import { Injectable } from '@nestjs/common';
import { DAY_MS, HOUR_MS, db, utcDay, utcHour, type Listing } from '@vehicles-marketplace/db';
import type { FunnelCounts, FunnelRange, ListingFunnel } from '@vehicles-marketplace/validation';
import { ImpressionsService } from './impressions.service';
import { emptyFunnel, engagementRates, median, percentile } from './performance-calculations';

@Injectable()
export class SellerMetricsService {
  constructor(private readonly impressions: ImpressionsService) {}

  async funnel(
    listing: Pick<Listing, 'id' | 'viewCount' | 'status' | 'publishedAt'>,
    range: FunnelRange,
    now = Date.now(),
  ): Promise<ListingFunnel> {
    const hourly = range === '24h';
    const startOfBucket = hourly ? utcHour : utcDay;
    const step = hourly ? HOUR_MS : DAY_MS;
    const current = startOfBucket(now);
    const since =
      range === 'lifetime' ? 0 : current - { '24h': 23, '7d': 6, '30d': 29 }[range] * step;
    const where = { listingId: listing.id, createdAt: { gte: new Date(since) } };
    const [metrics, likes, watchlists, prices] = await Promise.all([
      this.impressions.metrics([listing.id], since, hourly),
      db.like.findMany({ where, select: { createdAt: true } }),
      db.watchlist.findMany({ where, select: { createdAt: true } }),
      db.listingPriceHistory.findMany({
        where: { listingId: listing.id },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
        select: { pricePence: true, changedAt: true },
      }),
    ]);
    const priceChanges = prices.flatMap(({ changedAt, pricePence }, index) => {
      const previous = prices[index - 1];
      return previous && changedAt.getTime() >= since && pricePence !== previous.pricePence
        ? [{ changedAt: changedAt.toISOString(), changePence: pricePence - previous.pricePence }]
        : [];
    });
    const buckets = new Map<number, FunnelCounts>();
    const bucket = (start: number) => {
      const counts = buckets.get(start) ?? emptyFunnel();
      buckets.set(start, counts);
      return counts;
    };
    for (const { start, listingId: _, ...counts } of metrics) Object.assign(bucket(start), counts);
    for (const { createdAt } of likes) bucket(startOfBucket(createdAt.getTime())).likes++;
    for (const { createdAt } of watchlists) bucket(startOfBucket(createdAt.getTime())).watchlists++;
    const first =
      range === 'lifetime'
        ? Math.min(
            current,
            listing.publishedAt ? utcDay(listing.publishedAt.getTime()) : current,
            ...buckets.keys(),
            ...priceChanges.map(({ changedAt }) => utcDay(Date.parse(changedAt))),
          )
        : since;
    const total = emptyFunnel();
    const timeline: ListingFunnel['timeline'] = [];
    for (let start = first; start <= current; start += step) {
      const counts = buckets.get(start) ?? emptyFunnel();
      for (const key of Object.keys(total) as (keyof FunnelCounts)[]) total[key] += counts[key];
      timeline.push({ start: new Date(start).toISOString(), ...counts });
    }
    return {
      ...total,
      // New views are written to Listing and the date buckets in the same transaction.
      views: range === 'lifetime' ? Math.max(total.views, listing.viewCount) : total.views,
      sold: listing.status === 'SOLD',
      timeline,
      priceChanges,
    };
  }

  async stockTotals(listingIds: string[], now = Date.now()) {
    const totals = new Map(listingIds.map((id) => [id, emptyFunnel()]));
    const buckets = await this.impressions.metrics(listingIds, utcDay(now) - 29 * DAY_MS);
    for (const bucket of buckets) {
      const total = totals.get(bucket.listingId);
      if (!total) continue;
      total.searchImpressions += bucket.searchImpressions;
      total.feedImpressions += bucket.feedImpressions;
      total.views += bucket.views;
      total.messages += bucket.messages;
      total.viewingRequests += bucket.viewingRequests;
    }
    return totals;
  }

  async benchmarks(listingId: string, peerIds: string[], now: number) {
    const listingIds = [listingId, ...peerIds];
    const since = utcDay(now) - 29 * DAY_MS;
    const where = { listingId: { in: listingIds }, createdAt: { gte: new Date(since) } };
    const [metrics, likes, watchlists] = await Promise.all([
      this.impressions.metrics(listingIds, since),
      db.like.groupBy({ by: ['listingId'], where, _count: { _all: true } }),
      db.watchlist.groupBy({ by: ['listingId'], where, _count: { _all: true } }),
    ]);
    const totals = new Map(listingIds.map((id) => [id, emptyFunnel()]));
    for (const bucket of metrics) {
      const counts = totals.get(bucket.listingId)!;
      counts.searchImpressions += bucket.searchImpressions;
      counts.feedImpressions += bucket.feedImpressions;
      counts.views += bucket.views;
    }
    for (const row of likes) totals.get(row.listingId)!.likes = row._count._all;
    for (const row of watchlists) totals.get(row.listingId)!.watchlists = row._count._all;
    const target = engagementRates(totals.get(listingId)!);
    const peers = peerIds.map((id) => engagementRates(totals.get(id)!));
    const viewRates = peers.flatMap(({ viewRate }) => (viewRate === null ? [] : [viewRate]));
    const saveRates = peers.flatMap(({ saveRate }) => (saveRate === null ? [] : [saveRate]));
    return {
      rates: { ...target, medianViewRate: median(viewRates), medianSaveRate: median(saveRates) },
      percentile: target.viewRate === null ? null : percentile(target.viewRate, viewRates),
    };
  }
}
