import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { db } from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import type { DealerPerformance } from '@vehicles-marketplace/validation';
import { SellerPerformanceService } from '../seller-performance/seller-performance.service';
import { SellerMetricsService } from '../seller-performance/seller-metrics.service';
import { requireDealerRole } from './dealer-access';

const liveStatus = (status: string) => ['LIVE', 'RESERVED'].includes(status);

export function bottomQuartile(rows: { id: string; ctr: number | null }[]) {
  const ranked = rows.filter((row) => row.ctr !== null).sort((a, b) => a.ctr! - b.ctr!);
  if (ranked.length < 2) return new Set<string>();
  const cutoff = ranked[Math.ceil(ranked.length / 4) - 1]!.ctr!;
  const best = ranked.at(-1)!.ctr!;
  return new Set(
    ranked.filter((row) => row.ctr! <= cutoff && row.ctr! < best).map((row) => row.id),
  );
}

@Injectable()
export class DealerPerformanceService {
  private readonly ai: VehicleAi;
  constructor(
    private readonly performance: SellerPerformanceService,
    private readonly metrics: SellerMetricsService,
    config: ConfigService<Env, true>,
  ) {
    this.ai = new VehicleAi({
      APP_ENV: config.get('APP_ENV', { infer: true }),
      OPENAI_API_KEY: config.get('OPENAI_API_KEY', { infer: true }),
      OPENAI_DETAIL_MODEL: config.get('OPENAI_DETAIL_MODEL', { infer: true }),
    });
  }

  async rollup(dealerId: string, userId: string): Promise<DealerPerformance> {
    await requireDealerRole(dealerId, userId);
    const stock = await db.listing.findMany({
      where: { dealerId },
      orderBy: { id: 'asc' },
      select: { id: true, status: true, title: true, pricePence: true },
    });
    const metrics = await this.metrics.stockTotals(stock.map((listing) => listing.id));
    const listings: DealerPerformance['listings'] = [];
    // Fetch dealer-wide counts once. Limit pricing/score concurrency so a large
    // stock list can use the existing per-advert logic without exhausting the DB pool.
    for (let index = 0; index < stock.length; index += 4) {
      const batch = await Promise.all(
        stock.slice(index, index + 4).map(async (listing) => {
          const active = ['LIVE', 'RESERVED', 'DRAFT', 'PAUSED'].includes(listing.status);
          const funnel = metrics.get(listing.id)!;
          const score = await this.performance.score(userId, listing.id);
          const impressions = funnel.searchImpressions + funnel.feedImpressions;
          return {
            id: listing.id,
            title: listing.title || 'Vehicle listing',
            impressions,
            views: funnel.views,
            enquiries: funnel.messages,
            ctr: impressions > 0 ? funnel.views / impressions : null,
            advertScore: score.score.total,
            underperforming: false,
            overpriced:
              active && listing.pricePence > 0 && score.assessment.assessment === 'HIGH_PRICE',
            missingPhotos: active && score.coverage.missing.length > 0,
            highDemand:
              liveStatus(listing.status) &&
              score.score.engagement.viewRate !== null &&
              score.score.engagement.medianViewRate !== null &&
              score.score.engagement.viewRate > score.score.engagement.medianViewRate &&
              funnel.messages > 0,
          };
        }),
      );
      listings.push(...batch);
    }
    const live = new Set(stock.filter((row) => liveStatus(row.status)).map((row) => row.id));
    const bottom = bottomQuartile(listings.filter((row) => live.has(row.id)));
    listings.forEach((row) => {
      row.underperforming = bottom.has(row.id);
    });
    const diagnoses = {
      underperforming:
        listings.filter((row) => row.underperforming).length +
        ' vehicles underperforming on click-through rate.',
      overpriced:
        listings.filter((row) => row.overpriced).length + ' vehicles potentially overpriced.',
      photos:
        listings.filter((row) => row.missingPhotos).length +
        ' vehicles missing recommended photographs.',
      demand:
        listings.filter((row) => row.highDemand).length + ' vehicles showing high buyer demand.',
    };
    const selected = await this.ai
      .select(diagnoses, 'Prioritise stock insights for this dealer. Include all four facts.')
      .catch(() => '');
    // Keep every computed fact present, even when AI selects a subset.
    const facts = Object.values(diagnoses);
    const prioritized = facts
      .filter((fact) => selected.includes(fact))
      .sort((a, b) => selected.indexOf(a) - selected.indexOf(b));
    const ordered = [...prioritized, ...facts.filter((fact) => !prioritized.includes(fact))].join(
      ' ',
    );
    return {
      impressions: listings.reduce((sum, row) => sum + row.impressions, 0),
      views: listings.reduce((sum, row) => sum + row.views, 0),
      enquiries: listings.reduce((sum, row) => sum + row.enquiries, 0),
      listings,
      coach: ordered,
    };
  }
}
