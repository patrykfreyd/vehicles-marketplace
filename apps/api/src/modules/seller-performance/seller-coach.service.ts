import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import type { SellerCoach } from '@vehicles-marketplace/validation';
import { SellerMetricsService } from './seller-metrics.service';
import { SellerPerformanceService } from './seller-performance.service';

const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('en-GB');

export function renderCoach(
  diagnoses: Record<string, string>,
  recommendations: SellerCoach['recommendations'],
  selection?: { diagnosisId: string; actionIds: string[] },
): SellerCoach {
  const diagnosisId = selection?.diagnosisId;
  const actions = [...new Set(selection?.actionIds)].flatMap((id) => {
    const recommendation = recommendations.find(({ actionType }) => actionType === id);
    return recommendation ? [recommendation] : [];
  });
  return {
    diagnosis:
      diagnosisId && Object.hasOwn(diagnoses, diagnosisId)
        ? diagnoses[diagnosisId]!
        : Object.values(diagnoses)[0]!,
    recommendations: (actions.length ? actions : recommendations).slice(0, 3),
  };
}

@Injectable()
export class SellerCoachService {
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

  async coach(userId: string, id: string): Promise<SellerCoach> {
    const { listing, score, coverage, completeness, comparableCount } =
      await this.performance.score(userId, id);
    if (listing.status === 'SUSPENDED')
      return { diagnosis: 'This advert is suspended. Contact support.', recommendations: [] };
    if (listing.status === 'SOLD' || listing.status === 'ARCHIVED')
      return {
        diagnosis: listing.status === 'SOLD' ? 'This advert is sold.' : 'This advert is archived.',
        recommendations: [],
      };

    const funnel = await this.metrics.funnel(listing, '30d');
    const impressions = funnel.searchImpressions + funnel.feedImpressions;
    const { viewRate, medianViewRate, saveRate, medianSaveRate } = score.engagement;
    const diagnoses: Record<string, string> = {};
    if (viewRate !== null && medianViewRate !== null && viewRate < medianViewRate) {
      diagnoses.openRate = `Your advert’s view rate is ${percent.format(viewRate)} over the past 30 days. The median for comparable adverts with impressions is ${percent.format(medianViewRate)}.`;
    }
    if (saveRate !== null && medianSaveRate !== null && saveRate < medianSaveRate) {
      diagnoses.saveRate = `Your advert recorded ${percent.format(saveRate)} likes and watchlist adds per view over the past 30 days. The comparable median is ${percent.format(medianSaveRate)}.`;
    }
    if (score.breakdown.price === 40)
      diagnoses.price = 'Your asking price is above the estimated market range.';
    if (coverage.missing.length)
      diagnoses.photos = 'Your photo set is below the recommended coverage.';
    diagnoses.overview = impressions
      ? `Your advert recorded ${number.format(impressions)} impressions and ${number.format(funnel.views)} views over the past 30 days.`
      : 'There is no recorded exposure for this advert over the past 30 days.';

    const listingPath = `/api/v1/listings/${encodeURIComponent(id)}`;
    const vehiclePath = `/api/v1/vehicles/${encodeURIComponent(listing.vehicleId)}`;
    const recommendations: SellerCoach['recommendations'] = [];
    if (coverage.counts.EXTERIOR >= 2 && diagnoses.openRate)
      recommendations.push({
        text: 'Try a different exterior photo as your cover.',
        actionType: 'CHANGE_COVER_PHOTO',
        actionTarget: { method: 'POST', path: `${listingPath}/media/suggest-cover` },
      });
    if (score.breakdown.price === 40 || (comparableCount >= 3 && diagnoses.openRate))
      recommendations.push({
        text: 'Compare a different asking price with the estimated market range.',
        actionType: 'REVIEW_PRICE',
        actionTarget: { method: 'POST', path: `${vehiclePath}/price-simulate` },
      });
    if (coverage.missing.length)
      recommendations.push({
        text: `Add photos to improve ${coverage.missing.map((category) => category.toLowerCase()).join(', ')} coverage.`,
        actionType: 'ADD_PHOTOS',
        actionTarget: { method: 'POST', path: `${listingPath}/media` },
      });
    if (
      listing.vehicle.derivative?.status === 'APPROVED' &&
      (score.breakdown.description !== 100 || diagnoses.saveRate)
    )
      recommendations.push({
        text: 'Generate a fresh description from the details in your advert and review it before saving.',
        actionType: 'IMPROVE_DESCRIPTION',
        actionTarget: { method: 'POST', path: `${listingPath}/advert/regenerate` },
      });
    if (
      completeness.items.some(
        ({ field, status }) => field === 'serviceHistory' && status === 'WARNING',
      )
    )
      recommendations.push({
        text: 'Add the vehicle’s service history to help buyers assess it.',
        actionType: 'COMPLETE_SPECIFICATION',
        actionTarget: { method: 'PATCH', path: vehiclePath },
      });

    if (!recommendations.length) return renderCoach(diagnoses, recommendations);
    const selection = await this.ai
      .selectCoach(
        {
          funnel: {
            impressions,
            views: funnel.views,
            likes: funnel.likes,
            watchlists: funnel.watchlists,
          },
          score,
          comparableCount,
        },
        diagnoses,
        Object.fromEntries(recommendations.map(({ actionType, text }) => [actionType, text])),
      )
      .catch(() => undefined);
    return renderCoach(diagnoses, recommendations, selection);
  }
}
