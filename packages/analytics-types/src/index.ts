import { z } from 'zod';

export const AnalyticsEventNameSchema = z.enum([
  'SESSION_STARTED',
  'PAGE_VIEW',
  'REGISTER',
  'LOGIN',
  'SEARCH_PERFORMED',
  'SEARCH_ZERO_RESULTS',
  'SEARCH_RESULT_CLICKED',
  'SEARCH_SAVED',
  'LISTING_IMPRESSION',
  'LISTING_VIEW',
  'LISTING_DWELL',
  'PHOTO_EXTERIOR_VIEW',
  'PHOTO_INTERIOR_VIEW',
  'SPECIFICATIONS_VIEWED',
  'HISTORY_VIEWED',
  'LIKE',
  'WATCHLIST_ADD',
  'COMPARE_ADD',
  'SHARE',
  'MESSAGE_STARTED',
  'VIEWING_REQUESTED',
  'DISCOVER_SESSION_STARTED',
  'CAR_IMPRESSION',
  'CAR_SKIPPED',
  'DETAIL_OPENED',
  'SELL_STARTED',
  'REGISTRATION_LOOKUP',
  'VEHICLE_CONFIRMED',
  'ADVERT_STEP_STARTED',
  'ADVERT_STEP_COMPLETED',
  'ADVERT_ABANDONED',
  'PHOTO_UPLOADED',
  'AI_ADVERT_GENERATED',
  'AI_ADVERT_ACCEPTED',
  'ADVERT_PUBLISHED',
  'PRICE_CHANGED',
  'ADVERT_MARKED_SOLD',
  'AI_SEARCH_STARTED',
  'AI_SEARCH_COMPLETED',
  'AI_SEARCH_FAILED',
  // Additional events required by Plan 27's instrumentation checklist.
  'DISCOVER_SESSION_ENDED',
  'COMPARE_VIEW',
  'AI_ADVERT_REGENERATED',
  'RECOMMENDATION_IMPRESSION',
  'RECOMMENDATION_CLICK',
  'RECOMMENDATION_LIKE',
  'RECOMMENDATION_WATCH',
  'RECOMMENDATION_ENQUIRY',
]);
export type AnalyticsEventName = z.infer<typeof AnalyticsEventNameSchema>;

const dimension = z
  .string()
  .max(160)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const ulid = '[0-7][0-9A-HJKMNP-TV-Z]{25}';
const touchValue = z.string().trim().min(1).max(128);
export const AnalyticsDimensionsSchema = z.strictObject({
  listingId: dimension.optional(),
  vehicleId: dimension.optional(),
  derivativeId: dimension.optional(),
  generationId: dimension.optional(),
  modelId: dimension.optional(),
  makeId: dimension.optional(),
  searchId: dimension.optional(),
  recommendationId: dimension.optional(),
});
export type AnalyticsDimensions = z.infer<typeof AnalyticsDimensionsSchema>;

export const MarketingAttributionSchema = z.strictObject({
  source: touchValue.optional(),
  medium: touchValue.optional(),
  campaign: touchValue.optional(),
  referrer: z
    .string()
    .max(253)
    .regex(/^[a-zA-Z0-9.-]+$/)
    .optional(),
});
export type MarketingAttribution = z.infer<typeof MarketingAttributionSchema>;

const PropertiesSchema = z.record(z.string(), z.unknown()).refine((properties) => {
  try {
    const json = JSON.stringify(properties);
    return encodeURIComponent(json).replace(/%[0-9A-F]{2}/g, 'x').length <= 2048;
  } catch {
    return false;
  }
}, 'Event properties must fit in 2048 bytes');
export const AnalyticsEventSchema = AnalyticsDimensionsSchema.extend({
  id: z.string().regex(new RegExp(`^evt_${ulid}$`)),
  eventName: AnalyticsEventNameSchema,
  occurredAt: z.iso.datetime({ offset: true }),
  anonymousId: z
    .string()
    .regex(new RegExp(`^anon_${ulid}$`))
    .optional(),
  sessionId: z.string().regex(new RegExp(`^as_${ulid}$`)),
  // A client may mark pre-auth events even when they arrive with a signed-in batch.
  // A supplied user ID is an assertion checked against the authenticated session.
  actor: dimension.nullable().optional(),
  platform: z.enum(['web', 'mobile']).optional(),
  deviceType: z.enum(['desktop', 'mobile', 'tablet']).optional(),
  marketingConsent: z.boolean().optional(),
  attribution: MarketingAttributionSchema.optional(),
  properties: PropertiesSchema.optional(),
});
export const ANALYTICS_BATCH_SIZE = 12;
export const AnalyticsBatchSchema = z.strictObject({
  events: z.array(AnalyticsEventSchema).min(1).max(ANALYTICS_BATCH_SIZE),
});
export type AnalyticsEventInput = z.infer<typeof AnalyticsEventSchema>;

export function listingDimensions(listing: AnalyticsDimensions): AnalyticsDimensions {
  const { listingId, vehicleId, derivativeId, generationId, modelId, makeId } = listing;
  return { listingId, vehicleId, derivativeId, generationId, modelId, makeId };
}
