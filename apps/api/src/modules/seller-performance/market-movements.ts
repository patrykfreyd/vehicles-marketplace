import { DAY_MS, db, utcDay } from '@vehicles-marketplace/db';
import type { CompetitorIntelligence } from '@vehicles-marketplace/validation';
import { z } from 'zod';
import type { ComparableFilters, ComparableListing } from '../search/search.service';
import { median } from './performance-calculations';

const SnapshotListingsSchema = z.array(
  z.object({
    id: z.string(),
    pricePence: z.number(),
    mileageMiles: z.number(),
    year: z.number().nullable(),
  }),
);

export async function competitorPriceDrops(previous: Date, current: Date) {
  const snapshots = await db.marketSnapshotDaily.findMany({
    where: { date: { in: [previous, current] } },
    select: { date: true, listings: true },
  });
  const earlier = new Map<string, number>();
  const latest = new Map<string, number>();
  for (const snapshot of snapshots) {
    const prices = snapshot.date.getTime() === current.getTime() ? latest : earlier;
    for (const { id, pricePence } of SnapshotListingsSchema.parse(snapshot.listings))
      prices.set(id, pricePence);
  }
  return new Set(
    [...latest].filter(([id, price]) => (earlier.get(id) ?? price) > price).map(([id]) => id),
  );
}

export async function marketMovements(
  listingId: string,
  filters: ComparableFilters | undefined,
  active: ComparableListing[],
  now: number,
): Promise<CompetitorIntelligence['marketMovements']> {
  const unavailable = {
    since: null,
    pricesReducedCount: null,
    listingsRemovedCount: null,
    medianPriceChangePence: null,
  };
  if (!filters) return unavailable;
  const today = utcDay(now);
  const start = today - 7 * DAY_MS;
  const run = await db.marketSnapshotRun.findFirst({
    where: { date: { gte: new Date(start), lt: new Date(today) } },
    orderBy: { date: 'asc' },
  });
  if (!run) return unavailable;

  const derivativeIds =
    filters.derivativeIds ??
    (
      await db.derivative.findMany({
        where: {
          generationId: filters.generationIds ? { in: filters.generationIds } : undefined,
          generation: filters.modelIds ? { modelId: { in: filters.modelIds } } : undefined,
        },
        select: { id: true },
      })
    ).map(({ id }) => id);
  const snapshots = await db.marketSnapshotDaily.findMany({
    where: { date: run.date, derivativeId: { in: derivativeIds } },
    select: { listings: true },
  });
  const historical = snapshots
    .flatMap(({ listings }) => SnapshotListingsSchema.parse(listings))
    .filter(
      (row) =>
        row.id !== listingId &&
        row.mileageMiles >= (filters.minMileage ?? 0) &&
        row.mileageMiles <= (filters.maxMileage ?? Infinity) &&
        (filters.minYear === undefined || (row.year !== null && row.year >= filters.minYear)) &&
        (filters.maxYear === undefined || (row.year !== null && row.year <= filters.maxYear)),
    );
  const current = new Map(active.map(({ listingId: id, pricePence }) => [id, pricePence]));
  const currentMedian = median([...current.values()]);
  const previousMedian = median(historical.map(({ pricePence }) => pricePence));
  return {
    since: run.date.toISOString(),
    pricesReducedCount: historical.filter(
      ({ id, pricePence }) => (current.get(id) ?? Infinity) < pricePence,
    ).length,
    listingsRemovedCount: historical.filter(({ id }) => !current.has(id)).length,
    medianPriceChangePence:
      currentMedian === null || previousMedian === null
        ? null
        : Math.round(currentMedian - previousMedian),
  };
}
