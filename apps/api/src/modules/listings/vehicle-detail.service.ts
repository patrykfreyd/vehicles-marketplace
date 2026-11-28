import { Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { db } from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import type { StorageService } from '@vehicles-marketplace/storage';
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
  priceAssessment,
  VehicleAi,
} from '@vehicles-marketplace/vehicle-intelligence';
import { REDIS } from '../../common/redis/redis.module';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { ListingsService } from './listings.service';
import { SearchService } from '../search/search.service';

@Injectable()
export class VehicleDetailService {
  private readonly ai: VehicleAi;
  constructor(
    private readonly listings: ListingsService,
    private readonly search: SearchService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    config: ConfigService<Env, true>,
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
      select: { sellerId: true, status: true, updatedAt: true },
    });
    if (
      !row ||
      (!['LIVE', 'RESERVED'].includes(row.status) && row.sellerId !== user.id && !user.isAdmin)
    )
      throw new NotFoundException('Listing not found');
    return row;
  }

  async detail(user: CurrentUser, id: string): Promise<VehicleDetailResponse> {
    // Check live authorization BEFORE cache access: a paused listing must disappear immediately.
    const visible = await this.requireVisible(user, id);
    const key = `DETAIL:${id}:${visible.updatedAt.getTime()}`;
    const cached = await this.redis.get(key);
    if (cached) return VehicleDetailResponseSchema.parse(JSON.parse(cached));
    const listing = await this.listings.getById(user, id);
    // Cache and return the same privacy-safe representation for every viewer, including owners.
    listing.vehicle.registration = maskRegistration(listing.vehicle.registration);
    const v = listing.vehicle;
    const [derivative, media, equipment, mot, vehicle, seller, summary, facts] = await Promise.all([
      v.derivativeId
        ? db.derivative.findUnique({
            where: { id: v.derivativeId },
            include: { generation: { include: { model: { include: { make: true } } } } },
          })
        : null,
      db.media.findMany({ where: { listingId: id, status: 'DONE' }, orderBy: { position: 'asc' } }),
      db.vehicleEquipment.findMany({ where: { vehicleId: v.id }, include: { equipment: true } }),
      db.vehicleMotHistory.findMany({ where: { vehicleId: v.id }, orderBy: { testDate: 'desc' } }),
      db.vehicle.findUniqueOrThrow({ where: { id: v.id }, select: { motFetchedAt: true } }),
      db.user.findUniqueOrThrow({
        where: { id: listing.sellerId },
        select: { displayName: true, createdAt: true, sellerProfile: { select: { type: true } } },
      }),
      db.listingAiSummary.findUnique({ where: { listingId: id } }),
      listingFacts(id),
    ]);
    const year = v.firstRegisteredAt ? new Date(v.firstRegisteredAt).getUTCFullYear() : null;
    const comparables =
      v.derivativeId && year
        ? await db.listing.findMany({
            where: {
              id: { not: id },
              status: { in: ['LIVE', 'RESERVED'] },
              vehicle: {
                derivativeId: v.derivativeId,
                mileageMiles: {
                  gte: Math.max(0, v.mileageMiles - 15000),
                  lte: v.mileageMiles + 15000,
                },
                firstRegisteredAt: {
                  gte: new Date(Date.UTC(year - 1, 0, 1)),
                  lt: new Date(Date.UTC(year + 2, 0, 1)),
                },
              },
            },
            select: { pricePence: true },
          })
        : [];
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
      priceAssessment: priceAssessment(
        listing.pricePence,
        comparables.map((c) => c.pricePence),
      ),
      motHistory,
      motFetchedAt: vehicle.motFetchedAt?.toISOString() ?? null,
      mileageConsistency: mileageConsistency(motHistory, v.mileageMiles),
      sellerSummary: {
        displayName: seller.displayName || 'Seller',
        type: seller.sellerProfile?.type ?? 'PRIVATE',
        memberSince: seller.createdAt.toISOString(),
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
    await this.redis.set(key, JSON.stringify(result), 'EX', 60);
    return result;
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
            valuation: assessment
              ? `Provisional price assessment: ${assessment.assessment}; advertised comparable range £${assessment.marketRangeLowPence / 100}–£${assessment.marketRangeHighPence / 100}, from ${assessment.comparableCount} comparables. This is not a valuation.`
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
