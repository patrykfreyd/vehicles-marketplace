import { Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import { compareSuperlatives } from '@vehicles-marketplace/utils';
import type {
  CompareOrigin,
  CompareVehicle,
  CompareVerdict,
} from '@vehicles-marketplace/validation';
import { listingPriceAssessment } from '@vehicles-marketplace/vehicle-intelligence';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { AiSearchProvider } from '../ai-search/ai-search.provider';
import { compareBestOverall } from './compare-verdict';

function distanceMiles(
  origin: CompareOrigin | undefined,
  latitude: number | null,
  longitude: number | null,
) {
  if (!origin || latitude === null || longitude === null) return null;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const originLat = radians(origin.originLatitude);
  // Use an approximate seller location even when the original postcode was geocoded precisely.
  const listingLat = radians(Math.round(latitude * 100) / 100);
  const listingLong = Math.round(longitude * 100) / 100;
  const a =
    Math.sin((listingLat - originLat) / 2) ** 2 +
    Math.cos(originLat) *
      Math.cos(listingLat) *
      Math.sin(radians(listingLong - origin.originLongitude) / 2) ** 2;
  const miles = 3959 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
  return Math.round(miles * 10) / 10;
}

@Injectable()
export class CompareService {
  constructor(
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly ai: AiSearchProvider,
  ) {}

  async vehicles(ids: string[], origin?: CompareOrigin): Promise<CompareVehicle[]> {
    const rows = await db.listing.findMany({
      where: { id: { in: ids }, status: { in: ['LIVE', 'RESERVED'] } },
      select: {
        id: true,
        title: true,
        pricePence: true,
        locationPostcodeArea: true,
        latitude: true,
        longitude: true,
        seller: { select: { displayName: true, sellerProfile: { select: { type: true } } } },
        media: {
          where: { status: 'DONE' },
          orderBy: [{ isCoverPhoto: 'desc' }, { position: 'asc' }, { id: 'asc' }],
          take: 1,
          select: { thumbnailPath: true, mediumPath: true },
        },
        vehicle: {
          select: {
            derivativeId: true,
            firstRegisteredAt: true,
            mileageMiles: true,
            ownersCount: true,
            serviceHistoryType: true,
            mainDealerHistory: true,
            serviceRecordsAvailable: true,
            accidentDeclared: true,
            writeOffCategory: true,
            imported: true,
            dvlaTaxStatus: true,
            dvlaMotStatus: true,
            dvlaMotExpiryDate: true,
            _count: { select: { modifications: true } },
            equipment: {
              orderBy: { equipmentId: 'asc' },
              select: {
                source: true,
                equipment: { select: { id: true, name: true, category: true } },
              },
            },
            derivative: {
              select: {
                name: true,
                generation: { select: { model: { select: { make: { select: { name: true } } } } } },
                bodyStyle: true,
                fuel: true,
                transmissions: true,
                drivetrain: true,
                doors: true,
                seats: true,
                engineCapacityCc: true,
                powerBhp: true,
                torqueNm: true,
                zeroToSixtyTwoSeconds: true,
                topSpeedMph: true,
                combinedMpg: true,
                insuranceGroup: true,
                bootCapacityLitres: true,
                lengthMm: true,
                widthMm: true,
                heightMm: true,
              },
            },
          },
        },
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const ordered = ids.flatMap((id) => byId.get(id) ?? []);
    return Promise.all(
      ordered.map(async (row) => {
        const v = row.vehicle;
        const d = v.derivative;
        const image = row.media[0]?.thumbnailPath ?? row.media[0]?.mediumPath;
        return {
          listingId: row.id,
          title: row.title?.trim() || (d ? `${d.generation.model.make.name} ${d.name}` : 'Vehicle'),
          thumbnailUrl: image ? this.storage.getUrl(image) : null,
          pricePence: row.pricePence,
          mileageMiles: v.mileageMiles,
          firstRegisteredAt: v.firstRegisteredAt?.toISOString().slice(0, 10) ?? null,
          ownersCount: v.ownersCount,
          specification: {
            bodyStyle: d?.bodyStyle ?? null,
            fuel: d?.fuel ?? null,
            transmissions: d?.transmissions ?? [],
            drivetrain: d?.drivetrain ?? null,
            doors: d?.doors ?? null,
            seats: d?.seats ?? null,
            engineCapacityCc: d?.engineCapacityCc ?? null,
            powerBhp: d?.powerBhp ?? null,
            torqueNm: d?.torqueNm ?? null,
            zeroToSixtyTwoSeconds: d?.zeroToSixtyTwoSeconds ?? null,
            topSpeedMph: d?.topSpeedMph ?? null,
            combinedMpg: d?.combinedMpg ?? null,
            insuranceGroup: d?.insuranceGroup ?? null,
            bootCapacityLitres: d?.bootCapacityLitres ?? null,
            lengthMm: d?.lengthMm ?? null,
            widthMm: d?.widthMm ?? null,
            heightMm: d?.heightMm ?? null,
          },
          equipment: v.equipment.map(({ equipment, source }) => ({ ...equipment, source })),
          history: {
            serviceHistoryType: v.serviceHistoryType,
            mainDealerHistory: v.mainDealerHistory,
            serviceRecordsAvailable: v.serviceRecordsAvailable,
            accidentDeclared: v.accidentDeclared,
            writeOffCategory: v.writeOffCategory,
            imported: v.imported,
            modificationCount: v._count.modifications,
            motStatus: v.dvlaMotStatus,
            motExpiryDate: v.dvlaMotExpiryDate?.toISOString().slice(0, 10) ?? null,
          },
          taxStatus: v.dvlaTaxStatus,
          annualTaxPence: null,
          priceAssessment: await listingPriceAssessment(
            row.id,
            row.pricePence,
            v.derivativeId,
            v.firstRegisteredAt?.getUTCFullYear() ?? null,
            v.mileageMiles,
          ),
          seller: {
            displayName: row.seller.displayName?.trim() || 'Seller',
            type: row.seller.sellerProfile?.type ?? 'PRIVATE',
          },
          locationPostcodeArea: row.locationPostcodeArea,
          distanceMiles: distanceMiles(origin, row.latitude, row.longitude),
        };
      }),
    );
  }

  async verdict(ids: string[]): Promise<CompareVerdict> {
    const vehicles = await this.vehicles(ids);
    if (vehicles.length !== ids.length)
      throw new NotFoundException('A selected listing is unavailable');
    const deterministic = compareSuperlatives(vehicles);
    try {
      return { deterministic, bestOverall: await compareBestOverall(this.ai, vehicles) };
    } catch (cause) {
      throw new ServiceUnavailableException(
        'The AI comparison verdict is temporarily unavailable',
        {
          cause,
        },
      );
    }
  }
}
