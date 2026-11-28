import { z } from 'zod';
import { MoneyPenceSchema } from './common/money';
import { type SearchRequest } from './search/search-request';
import { PriceAssessmentSchema, VehicleDetailResponseSchema } from './vehicle-detail';

export const WEB_COMPARE_LIMIT = 5;
export const MOBILE_COMPARE_LIMIT = 3;
const listingId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\w-]+$/);
const listingIds = z
  .array(listingId)
  .min(2)
  .max(WEB_COMPARE_LIMIT)
  .refine((ids) => new Set(ids).size === ids.length, 'Choose different listings');
const coordinate = z.union([z.number(), z.string().trim().min(1)]);

export const CompareQuerySchema = z
  .object({
    listingIds: z
      .string()
      .max((128 + 1) * WEB_COMPARE_LIMIT - 1)
      .refine(
        (ids) => listingIds.safeParse(ids.split(',')).success,
        'Choose 2 to 5 different listings',
      ),
    originLatitude: coordinate.pipe(z.coerce.number<string | number>().min(-90).max(90)).optional(),
    originLongitude: coordinate
      .pipe(z.coerce.number<string | number>().min(-180).max(180))
      .optional(),
  })
  .refine(
    ({ originLatitude, originLongitude }) =>
      (originLatitude === undefined) === (originLongitude === undefined),
    { path: ['originLongitude'], message: 'Provide both origin coordinates' },
  );

export type CompareOrigin = Required<Pick<SearchRequest, 'originLatitude' | 'originLongitude'>>;
export const CompareVerdictRequestSchema = z.object({ listingIds });

const text = z.string().min(1);
const number = z.number().nonnegative().nullable();
export const CompareVehicleSchema = z.object({
  listingId,
  title: text,
  thumbnailUrl: text.nullable(),
  pricePence: MoneyPenceSchema,
  mileageMiles: z.number().int().nonnegative(),
  firstRegisteredAt: z.iso.date().nullable(),
  ownersCount: number,
  specification: z.object({
    bodyStyle: text.nullable(),
    fuel: text.nullable(),
    transmissions: z.array(text),
    drivetrain: text.nullable(),
    doors: number,
    seats: number,
    engineCapacityCc: number,
    powerBhp: number,
    torqueNm: number,
    zeroToSixtyTwoSeconds: number,
    topSpeedMph: number,
    combinedMpg: number,
    insuranceGroup: number,
    bootCapacityLitres: number,
    lengthMm: number,
    widthMm: number,
    heightMm: number,
  }),
  equipment: VehicleDetailResponseSchema.shape.equipment,
  history: z.object({
    serviceHistoryType: text.nullable(),
    mainDealerHistory: z.boolean().nullable(),
    serviceRecordsAvailable: z.boolean().nullable(),
    accidentDeclared: z.boolean(),
    writeOffCategory: text.nullable(),
    imported: z.boolean(),
    modificationCount: z.number().int().nonnegative(),
    motStatus: text.nullable(),
    motExpiryDate: z.iso.date().nullable(),
  }),
  taxStatus: text.nullable(),
  annualTaxPence: MoneyPenceSchema.nullable(),
  priceAssessment: PriceAssessmentSchema.nullable(),
  seller: VehicleDetailResponseSchema.shape.sellerSummary.pick({ displayName: true, type: true }),
  locationPostcodeArea: text.nullable(),
  distanceMiles: number,
});
export type CompareVehicle = z.infer<typeof CompareVehicleSchema>;
export const CompareResponseSchema = z.object({ vehicles: z.array(CompareVehicleSchema) });

const winners = z.array(listingId).max(WEB_COMPARE_LIMIT);
export const CompareDeterministicSchema = z.object({
  bestPerformance: winners,
  mostEconomical: winners,
  lowestMileage: winners,
  bestValue: winners,
});
export type CompareDeterministic = z.infer<typeof CompareDeterministicSchema>;
export const CompareVerdictResponseSchema = z.object({
  deterministic: CompareDeterministicSchema,
  bestOverall: z.object({ listingId, reasoning: text }),
});
export type CompareVerdict = z.infer<typeof CompareVerdictResponseSchema>;

export function comparisonIds(value: string) {
  return [...new Set(value.split(',').filter((id) => listingId.safeParse(id).success))].slice(
    0,
    WEB_COMPARE_LIMIT,
  );
}
