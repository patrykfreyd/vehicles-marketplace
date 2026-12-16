import { z } from 'zod';
import { PageResponseSchema } from './common/pagination';
import { SearchResultSchema } from './search/search-result';
import { MediaSchema } from './media/media';
import { PriceAssessmentSchema } from './vehicle-detail';
import { SellerTypeSchema } from './enums/seller-type';
import { RecommendationContextSchema } from './recommendations';

export const DiscoverTabSchema = z.enum(['FOR_YOU', 'NEARBY', 'LATEST', 'PRICE_DROPS']);
export const DiscoverRequestSchema = z
  .object({
    tab: DiscoverTabSchema.default('FOR_YOU'),
    cursor: z
      .string()
      .regex(/^dsc_[0-9A-HJKMNP-TV-Z]{26}$/)
      .optional(),
    originLatitude: z.coerce.number().min(-90).max(90).optional(),
    originLongitude: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((v) => (v.originLatitude === undefined) === (v.originLongitude === undefined), {
    message: 'Provide both location coordinates.',
    path: ['originLatitude'],
  })
  .refine((v) => v.tab !== 'NEARBY' || v.originLatitude !== undefined, {
    message: 'Choose a location to see nearby cars.',
    path: ['originLatitude'],
  });
export const DiscoverCardSchema = z.object({
  media: z.array(MediaSchema),
  sellerType: SellerTypeSchema,
  priceAssessment: PriceAssessmentSchema.nullable(),
});
export const DiscoverResponseSchema = PageResponseSchema(SearchResultSchema).extend({
  nextCursor: z.string().min(1).nullable(),
  // SearchResult remains the shared card identity; gallery data is separate.
  cards: z.record(z.string(), DiscoverCardSchema),
  recommendations: z.record(z.string(), RecommendationContextSchema).optional(),
});
export const SavedStateSchema = z.object({ liked: z.boolean(), watched: z.boolean() });
export const SavedStatesRequestSchema = z.object({
  listingIds: z.array(z.string().min(1)).min(1).max(20),
});
export const SavedStatesResponseSchema = z.object({
  states: z.record(z.string(), SavedStateSchema),
});
export type DiscoverTab = z.infer<typeof DiscoverTabSchema>;
export type DiscoverRequest = z.infer<typeof DiscoverRequestSchema>;
export type DiscoverResponse = z.infer<typeof DiscoverResponseSchema>;
export type DiscoverCard = z.infer<typeof DiscoverCardSchema>;
export type SavedState = z.infer<typeof SavedStateSchema>;
export type SavedStatesRequest = z.infer<typeof SavedStatesRequestSchema>;
export type SavedStatesResponse = z.infer<typeof SavedStatesResponseSchema>;
