import { z } from 'zod';
import { ListingSchema } from './listing/listing';
import { VehicleSchema } from './vehicle/vehicle';
import { MediaSchema } from './media/media';
import { MoneyPenceSchema } from './common/money';

const text = z.string().min(1);
const number = z.number().nullable();
export const DetailDerivativeSchema = z.object({
  id: text,
  name: text,
  generationId: text,
  bodyStyle: text,
  fuel: text,
  doors: number,
  seats: number,
  engineCapacityCc: number,
  cylinders: number,
  configuration: text.nullable(),
  aspiration: text.nullable(),
  engineFamily: text.nullable(),
  powerBhp: number,
  torqueNm: number,
  transmissions: z.array(text),
  drivetrain: text,
  zeroToSixtyTwoSeconds: number,
  topSpeedMph: number,
});
export const PriceAssessmentSchema = z.object({
  assessment: z.enum([
    'GREAT_PRICE',
    'GOOD_PRICE',
    'FAIR_PRICE',
    'HIGH_PRICE',
    'INSUFFICIENT_DATA',
  ]),
  marketRangeLowPence: MoneyPenceSchema.optional(),
  marketRangeHighPence: MoneyPenceSchema.optional(),
  comparableCount: z.number().int().nonnegative(),
  comparabilityTier: z.enum(['EXACT_DERIVATIVE', 'SAME_GENERATION', 'SAME_MODEL']).optional(),
  provisional: z.literal(true).optional(),
});
export type PriceAssessment = z.infer<typeof PriceAssessmentSchema>;

export const PriceSimulationRequestSchema = z.object({
  candidatePricePence: MoneyPenceSchema.min(1).max(2_147_483_647),
});
export const PriceSimulationResponseSchema = z.object({
  assessment: PriceAssessmentSchema,
  recommendedPricePence: MoneyPenceSchema.nullable(),
});
export type PriceSimulationResponse = z.infer<typeof PriceSimulationResponseSchema>;
export const MotTestSchema = z.object({
  testId: text,
  testDate: text,
  result: z.enum(['PASS', 'FAIL']),
  odometerValue: z.number().int().nonnegative().nullable(),
  odometerUnit: text.nullable(),
  advisories: z.array(text),
  defects: z.array(text),
  fetchedAt: text,
});
export const VehicleDetailResponseSchema = z.object({
  listing: ListingSchema,
  vehicle: VehicleSchema,
  derivative: DetailDerivativeSchema.nullable(),
  generation: z
    .object({ id: text, code: text, productionStartYear: z.number(), productionEndYear: number })
    .nullable(),
  model: z.object({ id: text, name: text }).nullable(),
  make: z.object({ id: text, name: text }).nullable(),
  media: z.array(MediaSchema),
  equipment: z.array(z.object({ id: text, name: text, category: text, source: text })),
  modifications: VehicleSchema.shape.modifications,
  priceHistory: ListingSchema.shape.priceHistory,
  priceAssessment: PriceAssessmentSchema.nullable(),
  motHistory: z.array(MotTestSchema),
  motFetchedAt: text.nullable(),
  mileageConsistency: z.enum(['NO_DECREASE_DETECTED', 'DECREASE_DETECTED', 'INSUFFICIENT_DATA']),
  viewerCanManage: z.boolean().optional(),
  sellerSummary: z.object({
    verifiedSeller: z.boolean().optional(),
    dealerId: z.string().optional(),
    rating: z.number().nullable().optional(),
    reviewCount: z.number().int().optional(),
    logoUrl: z.string().nullable().optional(),
    displayName: text,
    type: z.enum(['PRIVATE', 'DEALER']),
    memberSince: text,
  }),
  aiSummary: z.object({ summary: text, generatedAt: text }).nullable(),
  runningCosts: z.object({ taxStatus: text.nullable(), note: text }),
  dimensions: z.object({ note: text }),
});
export type VehicleDetailResponse = z.infer<typeof VehicleDetailResponseSchema>;
export type MotTest = z.infer<typeof MotTestSchema>;
export const AskVehicleAiRequestSchema = z.object({ question: z.string().trim().min(1).max(1000) });
export const AskVehicleAiResponseSchema = z.object({ answer: text });

export const VEHICLE_DETAIL_TABS = [
  'Overview',
  'Specification',
  'Equipment',
  'Performance',
  'Running Costs',
  'Dimensions',
  'History',
  'MOT',
  'Price History',
  'Seller',
] as const;
