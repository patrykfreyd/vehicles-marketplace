import { z } from 'zod';
import { ListingStatusSchema } from '../enums/listing-status';
import { MoneyPenceSchema } from '../common/money';

/** plans/11-vehicle-listing-data-model.md §7/§8 — `POST /listings/:id/status`. */
export const UpdateListingStatusRequestSchema = z
  .object({
    status: ListingStatusSchema,
    soldPricePence: MoneyPenceSchema.min(1).max(2_147_483_647).optional(),
  })
  .refine(({ status, soldPricePence }) => status === 'SOLD' || soldPricePence === undefined, {
    path: ['soldPricePence'],
    message: 'A sold price can only be supplied when marking an advert sold.',
  });

export type UpdateListingStatusRequest = z.infer<typeof UpdateListingStatusRequestSchema>;
