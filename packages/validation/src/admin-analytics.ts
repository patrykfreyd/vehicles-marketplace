import { z } from 'zod';
import { SearchRequestSchema } from './search/search-request';

export const AnalyticsDimensionSchema = z.enum([
  'all',
  'make',
  'model',
  'generation',
  'region',
  'platform',
  'device',
]);

export const AnalyticsReportQuerySchema = z
  .object({
    days: z.enum(['7', '30', '90']).default('90'),
    dimension: AnalyticsDimensionSchema.default('all'),
    value: z.string().min(1).max(160).optional(),
  })
  .refine(({ dimension, value }) => (dimension === 'all' ? !value : Boolean(value)), {
    path: ['value'],
    message: 'Choose a value for this breakdown.',
  });
export type AnalyticsReportQuery = z.infer<typeof AnalyticsReportQuerySchema>;

const count = z.number().int().nonnegative();
const average = z.number().nonnegative().nullable();
const date = z.iso.date();
export const AnalyticsDailyReportSchema = z.object({
  overview: z.array(
    z.object({
      date,
      dailyActiveUsers: count,
      weeklyActiveUsers: count,
      monthlyActiveUsers: count,
      newVisitors: count,
      returningVisitors: count,
      registrations: count,
      searchesPerformed: count,
      searchResultSamples: count,
      searchZeroResultRate: z.number().min(0).max(1),
      liveListings: count.nullable(),
      newListings: count,
      listingsSold: count,
      totalImpressions: count,
      totalViews: count,
      totalLikes: count,
      totalWatchlists: count,
      totalEnquiries: count,
      totalViewingRequests: count,
      avgDaysToSale: average,
      avgHoursToFirstEnquiry: average,
    }),
  ),
  search: z.array(
    z.object({
      date,
      searchType: z.string(),
      searchCount: count,
      zeroResultCount: count,
      avgResultCount: average,
      resultSamples: count,
    }),
  ),
  catalogue: z.array(
    z.object({
      level: z.enum(['make', 'model', 'generation']),
      makeId: z.string().nullable(),
      modelId: z.string().nullable(),
      generationId: z.string().nullable(),
      label: z.string(),
      pageViews: count,
      searchAppearances: count,
    }),
  ),
  filters: z.array(
    z.object({
      dimension: AnalyticsDimensionSchema,
      value: z.string(),
      label: z.string(),
    }),
  ),
  lastAggregatedDate: date.nullable(),
});
export type AnalyticsDailyReport = z.infer<typeof AnalyticsDailyReportSchema>;

export const AnalyticsDemandReportSchema = z.object({
  items: z.array(
    z.object({
      filters: z.array(z.string()),
      searchCount: count,
      availableListings: z.literal(0),
    }),
  ),
});
export type AnalyticsDemandReport = z.infer<typeof AnalyticsDemandReportSchema>;

export const AnalyticsAttributionReportSchema = z.object({
  items: z.array(
    z.object({
      campaign: z.string(),
      source: z.string().nullable(),
      medium: z.string().nullable(),
      visitors: count,
      searched: count,
      viewed: count,
      watchlisted: count,
      enquired: count,
      requestedViewing: count,
    }),
  ),
});
export type AnalyticsAttributionReport = z.infer<typeof AnalyticsAttributionReportSchema>;

// Use the same interpretation as public search. An unrecognised filter would
// make the inventory check unreliable, so skip those rows.
export function normalizeAnalyticsSearch(input: unknown) {
  const parsed = SearchRequestSchema.safeParse(input);
  if (!parsed.success || typeof input !== 'object' || input === null) return;
  if (Object.keys(input).some((key) => !Object.hasOwn(SearchRequestSchema.shape, key))) return;
  const { page: _page, pageSize: _pageSize, sort: _sort, ...filters } = parsed.data;
  // Location based on a buyer's precise coordinates stays out of reporting.
  if (filters.maxDistanceMiles !== undefined || filters.boundingBox) return;
  delete filters.originLatitude;
  delete filters.originLongitude;
  if (filters.query) {
    if (filters.query.length > 120 || /[@\r\n]|https?:\/\/|\d{7,}/i.test(filters.query)) return;
    filters.query = filters.query.trim().replace(/\s+/g, ' ').toLowerCase();
  }
  for (const value of Object.values(filters)) {
    if (Array.isArray(value)) value.sort();
  }
  const entries = Object.entries(filters).flatMap(([key, value]) => {
    if (value === undefined || value === '' || (Array.isArray(value) && !value.length)) return [];
    return [[key, Array.isArray(value) ? [...new Set(value)] : value]];
  });
  return Object.fromEntries(entries) as typeof filters;
}
