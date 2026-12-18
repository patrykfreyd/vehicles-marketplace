import { z } from 'zod';
import { RegistrationInputSchema } from './vehicle-lookup/registration';

export const PhoneVerificationRequestSchema = z.object({
  phoneNumber: z
    .string()
    .max(40)
    .transform((value) => {
      const compact = value.replace(/[\s()-]/g, '');
      return /^07\d{9}$/.test(compact) ? `+44${compact.slice(1)}` : compact;
    })
    .refine(
      (value) => /^\+[1-9]\d{7,14}$/.test(value),
      'Enter a mobile number with its country code',
    ),
});

export const PhoneVerificationConfirmSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{4,10}$/, 'Enter the code from your text message'),
});

export const PhoneVerificationStatusSchema = z.object({
  available: z.boolean(),
  phoneVerified: z.boolean(),
  verifiedSeller: z.boolean(),
  phoneLastFour: z.string().min(1).nullable(),
});

export const VehicleVerificationOverrideSchema = z.object({
  override: z.boolean().nullable(),
});

export const VehicleVerificationStatusSchema = z.object({ verifiedVehicle: z.boolean() });

export const VehicleHistoryRequestSchema = z
  .strictObject({
    registration: RegistrationInputSchema.optional(),
    vin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-HJ-NPR-Z0-9]{5,17}$/)
      .optional(),
  })
  .refine(
    ({ registration, vin }) => Boolean(registration) !== Boolean(vin),
    'Enter a registration or VIN.',
  );

export const VehicleDecodeResultSchema = z.object({
  registration: z.string().min(1).nullable(),
  vin: z.string().min(1).nullable(),
  make: z.string().min(1).nullable(),
  model: z.string().min(1).nullable(),
  year: z.number().int().nullable(),
  v5cIssueDates: z.array(z.string().min(1)).nullable(),
  sandbox: z.boolean(),
});

export const ProvenanceResultSchema = z.object({
  registration: z.string().min(1).nullable(),
  vin: z.string().min(1).nullable(),
  checkedAt: z.string().min(1).nullable(),
  outstandingFinance: z.boolean().nullable(),
  stolen: z.boolean().nullable(),
  policeMarkedStolen: z.boolean().nullable(),
  insurerTheftRecorded: z.boolean().nullable(),
  writtenOff: z.boolean().nullable(),
  writeOffCategory: z.string().min(1).nullable(),
  writeOffRecords: z
    .array(
      z.object({
        category: z.string().min(1).nullable(),
        lossDate: z.string().min(1).nullable(),
        status: z.string().min(1).nullable(),
      }),
    )
    .nullable(),
  sandbox: z.boolean(),
});

export const IdentityStatusSchema = z.object({
  status: z.enum(['not_started', 'requires_input', 'processing', 'verified', 'canceled']),
  liveMode: z.boolean().nullable(),
});

export const IdentitySessionSchema = IdentityStatusSchema.extend({
  url: z.string().url().nullable(),
});
