import { describe, expect, it } from 'vitest';
import { AnalyticsReportQuerySchema, normalizeAnalyticsSearch } from './admin-analytics';

describe('Analytics reports', () => {
  it('defaults to 90 days and requires a known range and a value for a breakdown', () => {
    expect(AnalyticsReportQuerySchema.parse({})).toEqual({ days: '90', dimension: 'all' });
    expect(AnalyticsReportQuerySchema.safeParse({ days: '365' }).success).toBe(false);
    expect(AnalyticsReportQuerySchema.safeParse({ dimension: 'postcode' }).success).toBe(false);
    expect(AnalyticsReportQuerySchema.safeParse({ dimension: 'make' }).success).toBe(false);
    expect(
      AnalyticsReportQuerySchema.safeParse({ dimension: 'device', value: 'mobile' }).success,
    ).toBe(true);
    expect(AnalyticsReportQuerySchema.safeParse({ value: 'mobile' }).success).toBe(false);
  });

  it('normalises equivalent searches without weakening inventory criteria', () => {
    expect(
      normalizeAnalyticsSearch({
        query: '  911  GT3 ',
        transmission: ['MANUAL', 'AUTOMATIC', 'MANUAL'],
        makeIds: [],
        page: 3,
        maxPricePence: 9000000,
      }),
    ).toEqual({ query: '911 gt3', transmission: ['AUTOMATIC', 'MANUAL'], maxPricePence: 9000000 });
    expect(normalizeAnalyticsSearch({ seats: 5 })).toBeUndefined();
    expect(normalizeAnalyticsSearch({ maxPricePence: -1 })).toBeUndefined();
    expect(
      normalizeAnalyticsSearch({ maxDistanceMiles: 10, originLatitude: 52, originLongitude: 0 }),
    ).toBeUndefined();
    expect(normalizeAnalyticsSearch({ query: 'driver@example.com' })).toBeUndefined();
  });
});
