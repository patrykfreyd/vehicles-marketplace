import { z } from 'zod';
import { ServiceHistoryTypeSchema } from './enums/service-history-type';
import { ModificationCategorySchema } from './enums/modification-category';
import { TyreConditionSchema } from './enums/tyre-condition';
import { ListingSchema } from './listing/listing';
import { RegistrationInputSchema } from './vehicle-lookup/registration';

export const ADVERT_STEPS = [
  'vehicle',
  'details',
  'photos',
  'advert',
  'price',
  'review',
  'package',
  'promotion',
  'checkout',
  'publish',
] as const;
export const AdvertStepSchema = z.enum(ADVERT_STEPS);
export type AdvertStep = z.infer<typeof AdvertStepSchema>;
export const DRAFT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const DraftStartSchema = z.object({
  dealerId: z.string().min(1).optional(),
  attemptId: z.string().regex(/^lst_[0-9A-HJKMNP-TV-Z]{26}$/),
  lookupId: z.string().min(1).optional(),
});
export const DraftVehicleSchema = z.object({
  registration: RegistrationInputSchema,
  derivativeId: z.string().min(1, 'Choose a derivative'),
});
export const DraftVehicleSelectionSchema = DraftVehicleSchema.extend({
  makeId: z.string().min(1, 'Choose a make'),
  modelId: z.string().min(1, 'Choose a model'),
  generationId: z.string().min(1, 'Choose a generation'),
});

const wholeNumber = (label: string, limit: number) =>
  z
    .string()
    .trim()
    .refine(
      (value) => /^\d+$/.test(value) && Number(value) <= limit,
      `Enter a whole number from 0 to ${limit.toLocaleString('en-GB')} for ${label}`,
    );

export const DraftDetailsSchema = z.object({
  mileage: wholeNumber('mileage', 2_147_483_647),
  firstRegistered: z.union([z.literal(''), z.iso.date('Use YYYY-MM-DD')]),
  owners: z.union([z.literal(''), wholeNumber('owners', 2_147_483_647)]),
  serviceHistory: z.union([z.literal(''), ServiceHistoryTypeSchema]),
  conditionNotes: z.string().trim().max(2_000),
  tyreCondition: z.union([z.literal(''), TyreConditionSchema]),
  keysCount: z.union([z.literal(''), wholeNumber('keys', 2_147_483_647)]),
  recentMaintenanceNotes: z.string().trim().max(2_000),
  additionalNotes: z.string().trim().max(4_000),
});
export const DraftAdvertSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(160),
  description: z.string().trim().min(1, 'Enter a description').max(10_000),
});
export const DraftModificationSchema = z.object({
  category: ModificationCategorySchema,
  brand: z.string().trim().max(160),
  product: z.string().trim().max(160),
  description: z.string().trim().max(2_000),
});
export const DraftPriceSchema = z.object({
  price: z
    .string()
    .trim()
    .refine(
      (value) =>
        /^\d+(\.\d{1,2})?$/.test(value) &&
        priceInPence(value) > 0 &&
        priceInPence(value) <= 2_147_483_647,
      'Enter a price between £0.01 and £21,474,836.47 with up to two decimal places',
    ),
});

export function priceInPence(value: string) {
  const [pounds, pence = ''] = value.split('.');
  return Number(pounds) * 100 + Number(pence.padEnd(2, '0'));
}

export const DraftStateSchema = z.object({
  listing: ListingSchema,
  step: AdvertStepSchema,
  vehicleName: z.string().min(1).nullable(),
  mileageSet: z.boolean(),
  lastGeneratedAdvert: DraftAdvertSchema.nullable().optional(),
});
export type DraftState = z.infer<typeof DraftStateSchema>;

export const DraftOptionsQuerySchema = z.object({
  kind: z.enum(['make', 'model', 'generation', 'derivative', 'equipment']),
  parentId: z.string().min(1).optional(),
});
export type DraftOptionsQuery = z.infer<typeof DraftOptionsQuerySchema>;
export const DraftOptionSchema = z.object({ id: z.string().min(1), name: z.string().min(1) });
export type DraftOption = z.infer<typeof DraftOptionSchema>;

export function reachableAdvertStep(
  checkpoint: AdvertStep,
  fields: {
    derivative: boolean;
    mileage: boolean;
    photo: boolean;
    title: string | null;
    description: string | null;
    pricePence: number;
  },
): AdvertStep {
  if (!fields.derivative) return 'vehicle';
  if (!fields.mileage || checkpoint === 'vehicle' || checkpoint === 'details') return 'details';
  if (!fields.photo || checkpoint === 'photos') return 'photos';
  if (!fields.title?.trim() || !fields.description?.trim() || checkpoint === 'advert')
    return 'advert';
  if (fields.pricePence <= 0 || checkpoint === 'price') return 'price';
  return checkpoint;
}
