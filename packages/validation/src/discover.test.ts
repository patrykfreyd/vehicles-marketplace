import { describe, expect, it } from 'vitest';
import {
  DiscoverRequestSchema,
  DiscoverResponseSchema,
  SavedStateSchema,
  SavedStatesRequestSchema,
} from './discover';

describe('Discover boundary schemas', () => {
  it('defaults to For You and validates tab and opaque cursor', () => {
    expect(DiscoverRequestSchema.parse({}).tab).toBe('FOR_YOU');
    expect(DiscoverRequestSchema.safeParse({ tab: 'FOLLOWING' }).success).toBe(false);
    expect(
      DiscoverRequestSchema.safeParse({ cursor: 'dsc_01ARZ3NDEKTSV4RRFFQ69G5FAV' }).success,
    ).toBe(true);
    expect(DiscoverRequestSchema.safeParse({ cursor: 'arbitrary' }).success).toBe(false);
  });
  it('requires both finite coordinates for Nearby, including valid zero coordinates', () => {
    expect(DiscoverRequestSchema.safeParse({ tab: 'NEARBY' }).success).toBe(false);
    expect(
      DiscoverRequestSchema.parse({ tab: 'NEARBY', originLatitude: '0', originLongitude: '0' })
        .originLatitude,
    ).toBe(0);
    for (const input of [
      { originLatitude: 20 },
      { originLongitude: 20 },
      { originLatitude: 91, originLongitude: 0 },
      { originLatitude: 0, originLongitude: -181 },
      { originLatitude: 'NaN', originLongitude: 0 },
    ])
      expect(DiscoverRequestSchema.safeParse(input).success).toBe(false);
  });
  it('bounds saved-state reads and requires explicit boolean state', () => {
    expect(SavedStatesRequestSchema.safeParse({ listingIds: ['lst_1'] }).success).toBe(true);
    for (const listingIds of [[], [''], Array(21).fill('lst_1')])
      expect(SavedStatesRequestSchema.safeParse({ listingIds }).success).toBe(false);
    expect(SavedStateSchema.safeParse({ liked: true, watched: false }).success).toBe(true);
    expect(SavedStateSchema.safeParse({ liked: 'true', watched: false }).success).toBe(false);
    expect(SavedStateSchema.safeParse({ liked: true }).success).toBe(false);
  });
  it('uses the shared search result contract and pagination', () => {
    const empty = {
      items: [],
      page: 1,
      pageSize: 20,
      total: 0,
      totalPages: 1,
      nextCursor: null,
      cards: {},
    };
    expect(DiscoverResponseSchema.safeParse(empty).success).toBe(true);
    expect(
      DiscoverResponseSchema.safeParse({ ...empty, items: [{ listingId: 'incomplete' }] }).success,
    ).toBe(false);
    expect(
      DiscoverResponseSchema.safeParse({
        ...empty,
        cards: { x: { media: [], sellerType: 'UNKNOWN', priceAssessment: null } },
      }).success,
    ).toBe(false);
  });
});
