import { z } from 'zod';

const id = z.string().min(1).max(200);
const date = z.iso.datetime().nullable();
export const PromotionPackageSchema = z.object({
  id,
  type: z.enum(['FEATURED_LISTING', 'BOOST', 'PREMIUM', 'VEHICLE_HISTORY_CHECK']),
  name: z.string(),
  description: z.string().nullable(),
  pricePence: z.number().int().positive(),
  durationDays: z.number().int().positive().nullable(),
});
export const PurchaseInputSchema = z.object({ packageId: id, listingId: id });
export const PurchaseSchema = z.object({
  id,
  listingId: id.nullable(),
  packageName: z.string(),
  packageType: PromotionPackageSchema.shape.type,
  amountPence: z.number().int(),
  status: z.enum(['PENDING', 'COMPLETED', 'REFUNDED', 'FAILED']),
  stripeInvoiceUrl: z.url().nullable(),
  effectUntil: date,
  createdAt: z.iso.datetime(),
});
export const PurchaseQuerySchema = z.object({ listingId: id.optional(), dealerId: id.optional() });
export const CheckoutSchema = z.object({ id, url: z.url() });
export const DealerPlanSchema = z.object({
  id,
  name: z.string(),
  pricePence: z.number().int().positive(),
  listingLimit: z.number().int().positive().nullable(),
});
export const DealerCheckoutInputSchema = z.object({ planId: id });
export const DealerBillingSchema = z.object({
  plans: DealerPlanSchema.array(),
  subscription: z
    .object({
      planId: id,
      status: z.string(),
      currentPeriodEnd: date,
    })
    .nullable(),
  liveCount: z.number().int().nonnegative(),
  canManage: z.boolean(),
  canOpenPortal: z.boolean(),
});
export type PromotionPackage = z.infer<typeof PromotionPackageSchema>;
export type Purchase = z.infer<typeof PurchaseSchema>;
export type DealerBilling = z.infer<typeof DealerBillingSchema>;
