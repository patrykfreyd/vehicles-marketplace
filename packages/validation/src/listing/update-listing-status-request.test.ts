import { describe, expect, it } from 'vitest';
import { UpdateListingStatusRequestSchema } from './update-listing-status-request';

describe('UpdateListingStatusRequestSchema', () => {
  it('accepts an optional positive sale price only for SOLD transitions', () => {
    for (const payload of [{ status: 'SOLD' }, { status: 'SOLD', soldPricePence: 2_000_000 }]) {
      expect(UpdateListingStatusRequestSchema.safeParse(payload).success).toBe(true);
    }
    expect(
      UpdateListingStatusRequestSchema.safeParse({ status: 'LIVE', soldPricePence: 1 }).success,
    ).toBe(false);
    for (const soldPricePence of [0, -1, 0.5, 2_147_483_648, '100', null]) {
      expect(
        UpdateListingStatusRequestSchema.safeParse({ status: 'SOLD', soldPricePence }).success,
      ).toBe(false);
    }
  });
  it('accepts a valid status', () => {
    expect(UpdateListingStatusRequestSchema.safeParse({ status: 'LIVE' }).success).toBe(true);
  });

  it('rejects an unknown status', () => {
    expect(UpdateListingStatusRequestSchema.safeParse({ status: 'EXPIRED' }).success).toBe(false);
  });

  it('rejects a missing status', () => {
    expect(UpdateListingStatusRequestSchema.safeParse({}).success).toBe(false);
  });
});
