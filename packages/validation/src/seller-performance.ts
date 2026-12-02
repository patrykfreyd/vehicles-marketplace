import { z } from 'zod';

const count = z.number().int().nonnegative();
const score = count.max(100).nullable();

export const ImpressionSurfaceSchema = z.enum(['search', 'feed']);
export type ImpressionSurface = z.infer<typeof ImpressionSurfaceSchema>;
export const MAX_IMPRESSION_BATCH = 100;
export const ListingImpressionBatchSchema = z.object({
  surface: ImpressionSurfaceSchema,
  listingIds: z
    .array(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/))
    .min(1)
    .max(MAX_IMPRESSION_BATCH),
});

export const FUNNEL_RANGES = ['24h', '7d', '30d', 'lifetime'] as const;
export const FunnelRangeSchema = z.enum(FUNNEL_RANGES);
export const FunnelQuerySchema = z.object({ range: FunnelRangeSchema.default('7d') });
export type FunnelRange = z.infer<typeof FunnelRangeSchema>;

const FunnelCountsSchema = z.object({
  searchImpressions: count,
  feedImpressions: count,
  views: count,
  likes: count,
  watchlists: count,
  messages: count,
  viewingRequests: count,
});
export type FunnelCounts = z.infer<typeof FunnelCountsSchema>;

export const ListingFunnelSchema = FunnelCountsSchema.extend({
  sold: z.boolean(),
  timeline: z.array(FunnelCountsSchema.extend({ start: z.iso.datetime() })),
  priceChanges: z.array(
    z.object({
      changedAt: z.iso.datetime(),
      changePence: z.number().int(),
    }),
  ),
});
export type ListingFunnel = z.infer<typeof ListingFunnelSchema>;

export const AdvertScoreSchema = z.object({
  total: count.max(100),
  breakdown: z.object({
    price: score,
    photos: score,
    description: score,
    completeness: score,
    engagement: score,
    sellerResponsiveness: score,
  }),
  engagement: z.object({
    viewRate: z.number().nonnegative().nullable(),
    saveRate: z.number().nonnegative().nullable(),
    medianViewRate: z.number().nonnegative().nullable(),
    medianSaveRate: z.number().nonnegative().nullable(),
  }),
});
export type AdvertScore = z.infer<typeof AdvertScoreSchema>;

export const CompetitorIntelligenceSchema = z.object({
  comparableCount: count,
  activeComparableCount: count,
  priceRank: count.nullable(),
  mileageRank: count.nullable(),
  specificationPercentile: score,
  engagementPercentile: score,
  medianDaysAdvertised: count.nullable(),
  daysAdvertised: count.nullable(),
  marketMovements: z.object({
    since: z.iso.datetime().nullable(),
    pricesReducedCount: count.nullable(),
    listingsRemovedCount: count.nullable(),
    medianPriceChangePence: z.number().int().nullable(),
  }),
});
export type CompetitorIntelligence = z.infer<typeof CompetitorIntelligenceSchema>;

export const CoachActionSchema = z.enum([
  'CHANGE_COVER_PHOTO',
  'REVIEW_PRICE',
  'ADD_PHOTOS',
  'IMPROVE_DESCRIPTION',
  'COMPLETE_SPECIFICATION',
]);
export type CoachAction = z.infer<typeof CoachActionSchema>;
export const SellerCoachSchema = z.object({
  diagnosis: z.string(),
  recommendations: z.array(
    z.object({
      text: z.string(),
      actionType: CoachActionSchema,
      actionTarget: z.object({
        method: z.enum(['POST', 'PATCH']),
        path: z.string(),
      }),
    }),
  ),
});
export type SellerCoach = z.infer<typeof SellerCoachSchema>;
