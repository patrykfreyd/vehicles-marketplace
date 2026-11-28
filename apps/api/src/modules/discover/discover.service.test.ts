import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import type Redis from 'ioredis';
import type { StorageService } from '@vehicles-marketplace/storage';
import { DiscoverRequestSchema } from '@vehicles-marketplace/validation';
import { DiscoverService } from './discover.service';
import type { SearchService } from '../search/search.service';
import type { PricingService } from '../pricing/pricing.service';

vi.mock('@vehicles-marketplace/db', async (original) => ({
  ...(await original<typeof import('@vehicles-marketplace/db')>()),
  db: {
    listing: { findMany: vi.fn(), findFirst: vi.fn() },
    like: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    watchlist: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));
const search = vi.fn();
const cache = new Map<string, string>();
const redis = {
  get: vi.fn(async (key: string) => cache.get(key)),
  set: vi.fn(async (key: string, value: string) => {
    cache.set(key, value);
  }),
};
const service = new DiscoverService(
  { search } as unknown as SearchService,
  redis as unknown as Redis,
  { getUrl: (path: string) => path } as StorageService,
  { assess: vi.fn() } as unknown as PricingService,
);
const empty = { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, searchId: 's' };
beforeEach(() => {
  vi.clearAllMocks();
  cache.clear();
  search.mockResolvedValue(empty);
  vi.mocked(db.listing.findMany).mockResolvedValue([]);
  vi.mocked(db.like.findMany).mockResolvedValue([]);
  vi.mocked(db.watchlist.findMany).mockResolvedValue([]);
});
describe('DiscoverService', () => {
  it('delegates Latest and Nearby to the search service with the correct sort/location', async () => {
    await service.feed(DiscoverRequestSchema.parse({ tab: 'LATEST' }));
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: 'NEWEST' }),
      undefined,
      undefined,
    );
    await service.feed(
      DiscoverRequestSchema.parse({ tab: 'NEARBY', originLatitude: 0, originLongitude: -1 }),
    );
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: 'DISTANCE_ASC', originLatitude: 0, originLongitude: -1 }),
      undefined,
      undefined,
    );
  });
  it('rejects expired cursors and cross-tab/location reuse', async () => {
    await expect(service.feed({ tab: 'LATEST', cursor: 'missing' })).rejects.toThrow('expired');
    cache.set('DISCOVER:wrong', JSON.stringify({ query: '["NEARBY",0,0]', page: 2 }));
    await expect(service.feed({ tab: 'LATEST', cursor: 'wrong' })).rejects.toThrow('changing feed');
  });
  it('snapshots a diverse candidate set and continues across page boundaries without refetching candidates', async () => {
    const candidates = Array.from({ length: 42 }, (_, i) => ({
      id: String(i),
      vehicle: { derivativeId: i < 21 ? 'a' : 'b' },
    }));
    vi.mocked(db.listing.findMany).mockResolvedValueOnce(candidates as never);
    const first = await service.feed({ tab: 'FOR_YOU' });
    const firstIds = search.mock.calls[0]![2] as string[];
    expect(firstIds.slice(0, 4)).toEqual(['0', '21', '1', '22']);
    const next = await service.feed({ tab: 'FOR_YOU', cursor: first.nextCursor! });
    expect(next.page).toBe(2);
    const nextIds = search.mock.calls[1]![2] as string[];
    expect(nextIds[0]).toBe('10');
    expect(nextIds.some((id) => firstIds.includes(id))).toBe(false);
    expect(redis.set).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'EX', 1800);
  });
  it('uses prior history before filtering recent drops and rechecks current visibility', async () => {
    vi.mocked(db.$queryRaw).mockResolvedValue([{ id: 'drop' }]);
    await service.feed({ tab: 'PRICE_DROPS' });
    const sql = vi.mocked(db.$queryRaw).mock.calls[0]![0] as { sql: string };
    expect(sql.sql).toContain('LAG(price_pence)');
    expect(sql.sql).toContain("INTERVAL '14 days'");
    expect(sql.sql).toContain("l.status IN ('LIVE', 'RESERVED')");
    expect(search).toHaveBeenCalledWith(expect.anything(), undefined, ['drop']);
  });
  it('ensures saves idempotently, isolates user ownership and allows removal of hidden listings', async () => {
    vi.mocked(db.listing.findFirst).mockResolvedValue({ id: 'l' } as never);
    await service.save('u', 'l', 'like', true);
    await service.save('u', 'l', 'like', true);
    await service.save('u', 'l', 'watch', true);
    const insert = {
      data: { id: expect.any(String), userId: 'u', listingId: 'l' },
      skipDuplicates: true,
    };
    expect(db.like.createMany).toHaveBeenCalledTimes(2);
    expect(db.like.createMany).toHaveBeenCalledWith(insert);
    expect(db.watchlist.createMany).toHaveBeenCalledWith(insert);
    vi.mocked(db.listing.findFirst).mockResolvedValue(null);
    await expect(service.save('u', 'l', 'watch', true)).rejects.toThrow('Listing not found');
    await service.save('u', 'l', 'watch', false);
    expect(db.watchlist.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u', listingId: 'l' },
    });
  });
});
