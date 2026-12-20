import { Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { db } from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import type { StorageService } from '@vehicles-marketplace/storage';
import { isVerifiedSeller, isVerifiedVehicle } from '@vehicles-marketplace/utils';
import {
  VehicleDetailResponseSchema,
  SearchRequestSchema,
  maskRegistration,
  type CurrentUser,
  type VehicleDetailResponse,
} from '@vehicles-marketplace/validation';
import {
  listingFacts,
  mileageConsistency,
  VehicleAi,
} from '@vehicles-marketplace/vehicle-intelligence';
import { REDIS } from '../../common/redis/redis.module';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { canAccessDealerListing } from '../dealers/dealer-access';
import { publicDealer } from '../dealers/dealers.service';
import { ListingsService } from './listings.service';
import { SearchService } from '../search/search.service';
import { PricingService } from '../pricing/pricing.service';

@Injectable()
export class VehicleDetailService {
  private readonly ai: VehicleAi;
  constructor(
    private readonly listings: ListingsService,
    private readonly search: SearchService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    config: ConfigService<Env, true>,
    private readonly pricing: PricingService,
  ) {
    this.ai = new VehicleAi({
      APP_ENV: config.get('APP_ENV', { infer: true }),
      OPENAI_API_KEY: config.get('OPENAI_API_KEY', { infer: true }),
      OPENAI_DETAIL_MODEL: config.get('OPENAI_DETAIL_MODEL', { infer: true }),
    });
  }

  private async requireVisible(user: CurrentUser, id: string) {
    const row = await db.listing.findUnique({
      where: { id },
      select: {
        sellerId: true,
        dealerId: true,
        status: true,
        updatedAt: true,
        pricePence: true,
        seller: { select: { emailVerified: true, phoneVerified: true } },
        vehicle: {
          select: {
            id: true,
            derivativeId: true,
            mileageMiles: true,
            firstRegisteredAt: true,
            registrationVerified: true,
            mileageConsistencyFlag: true,
            manualVerificationOverride: true,
          },
        },
      },
    });
    if (
      !row ||
      (!['LIVE', 'RESERVED'].includes(row.status) &&
        !user.isAdmin &&
        !(await canAccessDealerListing(row, user.id)))
    )
      throw new NotFoundException('Listing not found');
    return row;
  }

  async detail(user: CurrentUser, id: string): Promise<VehicleDetailResponse> {
    // Check live authorization BEFORE cache access: a paused listing must disappear immediately.
    const visible = await this.requireVisible(user, id);
    const viewerCanManage = await canAccessDealerListing(visible, user.id);
    const key = `DETAIL:${id}:${visible.updatedAt.getTime()}:v2`;
    const cached = visible.status === 'DRAFT' ? null : await this.redis.get(key);
    const dealer = visible.dealerId ? await publicDealer(visible.dealerId) : null;
    const verifiedSeller = dealer ? !!dealer.verifiedAt : isVerifiedSeller(visible.seller);
    if (cached) {
      const detail = VehicleDetailResponseSchema.parse(JSON.parse(cached));
      const verifiedVehicle = isVerifiedVehicle(visible.vehicle);
      detail.vehicle.verifiedVehicle = verifiedVehicle;
      detail.listing.vehicle.verifiedVehicle = verifiedVehicle;
      detail.sellerSummary.verifiedSeller = verifiedSeller;
      if (dealer)
        Object.assign(detail.sellerSummary, {
          dealerId: dealer.id,
          displayName: dealer.businessName,
          type: 'DEALER',
          rating: dealer.rating,
          reviewCount: dealer.reviewCount,
          logoUrl: dealer.logoUrl,
          memberSince: dealer.createdAt.toISOString(),
        });
      return { ...detail, viewerCanManage };
    }
    const listing = await this.listings.getById(user, id);
    // Cache and return the same privacy-safe representation for every viewer, including owners.
    listing.vehicle.registration = maskRegistration(listing.vehicle.registration);
    const v = listing.vehicle;
    const [derivative, media, equipment, mot, vehicle, seller, summary, facts, assessment] =
      await Promise.all([
        v.derivativeId
          ? db.derivative.findUnique({
              where: { id: v.derivativeId },
              include: { generation: { include: { model: { include: { make: true } } } } },
            })
          : null,
        db.media.findMany({
          where: { listingId: id, status: 'DONE' },
          orderBy: { position: 'asc' },
        }),
        db.vehicleEquipment.findMany({ where: { vehicleId: v.id }, include: { equipment: true } }),
        db.vehicleMotHistory.findMany({
          where: { vehicleId: v.id },
          orderBy: { testDate: 'desc' },
        }),
        db.vehicle.findUniqueOrThrow({ where: { id: v.id }, select: { motFetchedAt: true } }),
        db.user.findUniqueOrThrow({
          where: { id: listing.sellerId },
          select: { displayName: true, createdAt: true, sellerProfile: { select: { type: true } } },
        }),
        db.listingAiSummary.findUnique({ where: { listingId: id } }),
        listingFacts(id),
        this.pricing.assess(v, listing.pricePence).then(({ assessment }) => assessment),
      ]);
    const motHistory = mot.map((t) => ({
      ...t,
      testDate: t.testDate.toISOString(),
      fetchedAt: t.fetchedAt.toISOString(),
    }));
    const result = VehicleDetailResponseSchema.parse({
      listing,
      vehicle: v,
      derivative,
      generation: derivative?.generation ?? null,
      model: derivative?.generation.model ?? null,
      make: derivative?.generation.model.make ?? null,
      media: media.map((m) => ({
        ...m,
        originalUrl: this.storage.getUrl(m.originalPath),
        largeUrl: m.largePath ? this.storage.getUrl(m.largePath) : null,
        mediumUrl: m.mediumPath ? this.storage.getUrl(m.mediumPath) : null,
        thumbnailUrl: m.thumbnailPath ? this.storage.getUrl(m.thumbnailPath) : null,
        createdAt: m.createdAt.toISOString(),
        updatedAt: m.updatedAt.toISOString(),
      })),
      equipment: equipment.map((e) => ({ ...e.equipment, source: e.source })),
      modifications: v.modifications,
      priceHistory: listing.priceHistory,
      priceAssessment: assessment,
      motHistory,
      motFetchedAt: vehicle.motFetchedAt?.toISOString() ?? null,
      mileageConsistency: mileageConsistency(motHistory, v.mileageMiles),
      sellerSummary: {
        verifiedSeller,
        displayName: dealer?.businessName || seller.displayName || 'Seller',
        type: dealer ? 'DEALER' : (seller.sellerProfile?.type ?? 'PRIVATE'),
        ...(dealer
          ? {
              dealerId: dealer.id,
              rating: dealer.rating,
              reviewCount: dealer.reviewCount,
              logoUrl: dealer.logoUrl,
            }
          : {}),
        memberSince: (dealer?.createdAt ?? seller.createdAt).toISOString(),
      },
      aiSummary:
        summary?.inputHash === facts.inputHash
          ? { summary: summary.summary, generatedAt: summary.generatedAt.toISOString() }
          : null,
      runningCosts: {
        taxStatus: v.dvlaTaxStatus,
        note: 'Fuel economy, insurance and annual tax costs are not available in the current catalogue.',
      },
      dimensions: { note: 'Dimensions are not available in the current catalogue.' },
    });
    if (visible.status !== 'DRAFT') await this.redis.set(key, JSON.stringify(result), 'EX', 60);
    return { ...result, viewerCanManage };
  }

  async priceAssessment(user: CurrentUser, id: string) {
    const listing = await this.requireVisible(user, id);
    const { assessment } = await this.pricing.assess(listing.vehicle, listing.pricePence);
    return assessment;
  }

  async similar(user: CurrentUser, id: string) {
    await this.requireVisible(user, id);
    const row = await db.listing.findUniqueOrThrow({
      where: { id },
      include: { vehicle: { include: { derivative: true } } },
    });
    if (!row.vehicle.derivative)
      return { searchId: 'similar', items: [], page: 1, pageSize: 6, total: 0, totalPages: 1 };
    return this.search.search(
      SearchRequestSchema.parse({
        generationIds: [row.vehicle.derivative.generationId],
        minPricePence: Math.floor(row.pricePence * 0.8),
        maxPricePence: Math.ceil(row.pricePence * 1.2),
        pageSize: 6,
      }),
      id,
      undefined,
      user.id,
    );
  }

  async ask(user: CurrentUser, id: string, question: string) {
    await this.requireVisible(user, id);
    const context = await listingFacts(id);
    const row = await db.listing.findUniqueOrThrow({ where: { id }, select: { pricePence: true } });
    const detail = await this.detail(user, id);
    const assessment = detail.priceAssessment;
    try {
      return {
        answer: await this.ai.ask(
          {
            ...context.facts,
            price: `Current advertised price: £${(row.pricePence / 100).toLocaleString('en-GB')}.`,
            valuation:
              assessment?.marketRangeLowPence !== undefined &&
              assessment.marketRangeHighPence !== undefined
                ? `Price assessment ${assessment.assessment}. Estimated market range £${assessment.marketRangeLowPence / 100}–£${assessment.marketRangeHighPence / 100} from ${assessment.comparableCount} comparable listings at tier ${assessment.comparabilityTier}. The estimate can include asking and seller-reported sale prices.`
                : 'There are insufficient comparables for a price assessment.',
            priceHistory: `Recorded price history: ${detail.priceHistory.map((p) => `${p.changedAt.slice(0, 10)}: £${(p.pricePence / 100).toLocaleString('en-GB')}`).join('; ') || 'Not recorded'}.`,
          },
          context.engine,
          question,
        ),
      };
    } catch {
      throw new ServiceUnavailableException(
        'AI is temporarily unavailable. The recorded vehicle details remain available.',
      );
    }
  }
}
