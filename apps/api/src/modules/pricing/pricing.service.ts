import { Injectable } from '@nestjs/common';
import { db, type Prisma } from '@vehicles-marketplace/db';
import { assessComparablePrices } from '@vehicles-marketplace/vehicle-intelligence';
import type { PriceAssessment } from '@vehicles-marketplace/validation';
import {
  SearchService,
  type ComparableFilters,
  type ComparableListing,
} from '../search/search.service';

const PREFERRED_COMPARABLE_COUNT = 5;
const MILEAGE_TOLERANCE_PERCENT = 15;
type Tier = NonNullable<PriceAssessment['comparabilityTier']>;

interface ValuationVehicle {
  id: string;
  derivativeId: string | null;
  mileageMiles: number;
  firstRegisteredAt: Date | string | null;
}

interface ComparableSet {
  comparables: ComparableListing[];
  tier?: Tier;
  filters?: ComparableFilters;
}

@Injectable()
export class PricingService {
  constructor(private readonly search: SearchService) {}

  async comparablesFor(
    vehicle: ValuationVehicle,
    tx?: Prisma.TransactionClient,
  ): Promise<ComparableSet> {
    const derivative = vehicle.derivativeId
      ? await (tx ?? db).derivative.findUnique({
          where: { id: vehicle.derivativeId },
          select: { id: true, generationId: true, generation: { select: { modelId: true } } },
        })
      : null;
    if (!derivative) return { comparables: [] };

    const year = vehicle.firstRegisteredAt
      ? new Date(vehicle.firstRegisteredAt).getUTCFullYear()
      : undefined;
    const filters = {
      minMileage: Math.ceil((vehicle.mileageMiles * (100 - MILEAGE_TOLERANCE_PERCENT)) / 100),
      maxMileage: Math.floor((vehicle.mileageMiles * (100 + MILEAGE_TOLERANCE_PERCENT)) / 100),
      ...(year === undefined ? {} : { minYear: year - 1, maxYear: year + 1 }),
    };
    const tiers = [
      { tier: 'EXACT_DERIVATIVE' as const, filters: { derivativeIds: [derivative.id] } },
      { tier: 'SAME_GENERATION' as const, filters: { generationIds: [derivative.generationId] } },
      { tier: 'SAME_MODEL' as const, filters: { modelIds: [derivative.generation.modelId] } },
    ];
    let result: ComparableSet = { comparables: [] };
    for (const { tier, filters: catalogue } of tiers) {
      const criteria = { ...filters, ...catalogue };
      const comparables = await this.search.findComparableListings(criteria, vehicle.id, tx);
      result = { comparables, tier, filters: criteria };
      if (comparables.length >= PREFERRED_COMPARABLE_COUNT) break;
    }
    return result;
  }

  async assess(vehicle: ValuationVehicle, pricePence: number) {
    return this.assessSet(await this.comparablesFor(vehicle), pricePence);
  }

  assessSet({ comparables, tier }: ComparableSet, pricePence: number) {
    return assessComparablePrices(
      pricePence,
      comparables.map(({ pricePence, status }) => ({ pricePence, sold: status === 'SOLD' })),
      tier,
    );
  }
}
