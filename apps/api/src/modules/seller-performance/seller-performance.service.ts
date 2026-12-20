import { Injectable, NotFoundException } from '@nestjs/common';
import { DAY_MS, db } from '@vehicles-marketplace/db';
import type {
  AdvertScore,
  CompetitorIntelligence,
  FunnelRange,
} from '@vehicles-marketplace/validation';
import { advertCompleteness } from '../advert-assistance/advert-completeness';
import { MediaService } from '../media/media.service';
import { PricingService } from '../pricing/pricing.service';
import { marketMovements } from './market-movements';
import {
  PRICE_SCORES,
  averageScore,
  engagementScore,
  median,
  percentile,
  scorePhotos,
} from './performance-calculations';
import { dealerListingAccess } from '../dealers/dealer-access';
import { SellerMetricsService } from './seller-metrics.service';

@Injectable()
export class SellerPerformanceService {
  constructor(
    private readonly pricing: PricingService,
    private readonly media: MediaService,
    private readonly metrics: SellerMetricsService,
  ) {}

  async ownedListing(userId: string, id: string) {
    const listing = await db.listing.findFirst({
      where: { id, ...dealerListingAccess(userId) },
      include: {
        vehicle: {
          include: {
            derivative: { select: { status: true } },
            _count: { select: { equipment: { where: { source: 'SELLER_DECLARED' } } } },
          },
        },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    return listing;
  }

  async funnel(userId: string, id: string, range: FunnelRange) {
    return this.metrics.funnel(await this.ownedListing(userId, id), range);
  }

  async score(userId: string, id: string) {
    const listing = await this.ownedListing(userId, id);
    const now = Date.now();
    const set = await this.pricing.comparablesFor(listing.vehicle);
    const [coverage, benchmark] = await Promise.all([
      this.media.coverageForListing(id, true),
      this.metrics.benchmarks(
        id,
        set.comparables.map((row) => row.listingId),
        now,
      ),
    ]);
    const assessment = this.pricing.assessSet(set, listing.pricePence).assessment;
    const completeness = advertCompleteness(listing, listing.vehicle, coverage, 'vehicle');
    const breakdown = {
      price: listing.pricePence > 0 ? PRICE_SCORES[assessment.assessment] : null,
      photos: scorePhotos(coverage),
      description: advertCompleteness(listing, listing.vehicle, coverage, 'copy').score,
      completeness: completeness.score,
      engagement: engagementScore(benchmark.rates),
      sellerResponsiveness: null,
    };
    const score: AdvertScore = {
      total: averageScore(Object.values(breakdown)) ?? 0,
      breakdown,
      engagement: benchmark.rates,
    };
    return {
      listing,
      score,
      coverage,
      completeness,
      assessment,
      comparableCount: assessment.comparableCount,
    };
  }

  async competitorIntelligence(userId: string, id: string): Promise<CompetitorIntelligence> {
    const listing = await this.ownedListing(userId, id);
    const now = Date.now();
    const { comparables, filters } = await this.pricing.comparablesFor(listing.vehicle);
    const active = comparables.filter((comparable) => comparable.status !== 'SOLD');
    const peerIds = active.map((row) => row.listingId);
    const [details, benchmark, movements] = await Promise.all([
      db.listing.findMany({
        where: { id: { in: peerIds } },
        select: {
          publishedAt: true,
          vehicle: {
            select: {
              mileageMiles: true,
              _count: { select: { equipment: { where: { source: 'SELLER_DECLARED' } } } },
            },
          },
        },
      }),
      this.metrics.benchmarks(id, peerIds, now),
      marketMovements(id, filters, active, now),
    ]);
    const days = (date: Date) => Math.max(0, Math.floor((now - date.getTime()) / DAY_MS));
    const medianDays = median(
      details.flatMap(({ publishedAt }) => (publishedAt ? [days(publishedAt)] : [])),
    );
    return {
      // The valuation includes confirmed sales. Market ranks use active adverts.
      comparableCount: comparables.length,
      activeComparableCount: active.length,
      priceRank:
        active.length && listing.pricePence > 0
          ? 1 + active.filter((comparable) => comparable.pricePence < listing.pricePence).length
          : null,
      mileageRank:
        details.length && (listing.wizardStep === null || listing.wizardMileageSet)
          ? 1 +
            details.filter(({ vehicle }) => vehicle.mileageMiles < listing.vehicle.mileageMiles)
              .length
          : null,
      specificationPercentile: percentile(
        listing.vehicle._count.equipment,
        details.map(({ vehicle }) => vehicle._count.equipment),
      ),
      engagementPercentile: benchmark.percentile,
      medianDaysAdvertised: medianDays === null ? null : Math.round(medianDays),
      daysAdvertised: listing.publishedAt ? days(listing.publishedAt) : null,
      marketMovements: movements,
    };
  }
}
