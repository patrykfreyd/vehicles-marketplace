import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, PERSONALIZATION_VERSION } from '@vehicles-marketplace/db';
import type Redis from 'ioredis';
import type { StorageService } from '@vehicles-marketplace/storage';
import { DiscoverRequestSchema } from '@vehicles-marketplace/validation';
import { DiscoverService } from './discover.service';
import type { SearchService } from '../search/search.service';
import type { PricingService } from '../pricing/pricing.service';
import { PersonalizationService } from './personalization.service';

vi.mock('@vehicles-marketplace/db', async (original) => ({
  ...(await original<typeof import('@vehicles-marketplace/db')>()),
  db: {
    listing: { findMany: vi.fn(), findFirst: vi.fn() },
    like: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    watchlist: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    userInterestProfile: { findUnique: vi.fn() },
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
  new PersonalizationService(),
);
const empty = { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, searchId: 's' };
beforeEach(() => {
  vi.clearAllMocks();
  cache.clear();
  search.mockResolvedValue(empty);
  vi.mocked(db.listing.findMany).mockResolvedValue([]);
  vi.mocked(db.like.findMany).mockResolvedValue([]);
  vi.mocked(db.watchlist.findMany).mockResolvedValue([]);
  vi.mocked(db.userInterestProfile.findUnique).mockResolvedValue(null);
});
describe('DiscoverService', () => {
  it('delegates Latest and Nearby to the search service with the correct sort/location', async () => {
    await service.feed(DiscoverRequestSchema.parse({ tab: 'LATEST' }));
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: 'NEWEST' }),
      undefined,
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
    expect(search).toHaveBeenCalledWith(expect.anything(), undefined, ['drop'], undefined);
  });
  it('preserves cold-start order and shares a diverse, spec-aware ranking with the homepage', async () => {
    const rows = [
      ...Array.from({ length: 24 }, (_, index) => ({
        id: `other-${index}`,
        model: 'porsche',
        spec: 'FWD',
      })),
      ...Array.from({ length: 24 }, (_, index) => ({
        id: `bmw-${index}`,
        model: index % 2 ? 'm3' : 'm4',
        spec: index < 6 ? 'AWD' : 'RWD',
      })),
    ].map(({ id, model, spec }) => ({
      id,
      pricePence: id.startsWith('bmw') ? 4_900_000 : 12_000_000,
      vehicle: {
        derivativeId: `${model}-${spec}`,
        derivative: {
          id: `${model}-${spec}`,
          drivetrain: spec,
          generationId: model,
          generation: {
            modelId: model,
            model: { makeId: model === 'porsche' ? 'porsche' : 'bmw' },
          },
        },
        equipment: [],
        modifications: [],
      },
    }));
    const learned = {
      algorithmVersion: PERSONALIZATION_VERSION,
      computedAt: new Date(),
      weights: {
        interactions: 5,
        makes: { bmw: 1 },
        models: { m3: 1, m4: 1 },
        generations: { m3: 1, m4: 1 },
        derivatives: {},
        attributes: { 'drivetrain:AWD': 1 },
      },
    };
    vi.mocked(db.userInterestProfile.findUnique)
      .mockResolvedValueOnce({
        ...learned,
        weights: { ...learned.weights, interactions: 4 },
      } as never)
      .mockResolvedValue(learned as never);
    const inventory = vi.mocked(db.listing.findMany);
    const getIds = () => search.mock.lastCall![2] as string[];
    inventory.mockResolvedValueOnce(rows as never);
    await service.feed({ tab: 'FOR_YOU' });
    const cold = getIds();
    inventory.mockResolvedValueOnce(rows as never);
    await service.feed({ tab: 'FOR_YOU' }, 'cold-user');
    expect(getIds()).toEqual(cold);

    inventory.mockResolvedValueOnce(rows as never).mockResolvedValueOnce(rows as never);
    const first = await service.feed({ tab: 'FOR_YOU' }, 'buyer');
    const personalized = getIds();
    const ranked = (ids: string[]) => ids.filter((id) => id.startsWith('bmw'));
    expect(ranked(personalized)).toHaveLength(16);
    expect(ranked(personalized).length).toBeGreaterThan(ranked(cold).length);
    expect(personalized.filter((_, i) => (i + 1) % 5 === 0)).toEqual(
      personalized.filter((id) => id.startsWith('other')),
    );
    expect(ranked(personalized).slice(0, 6)).toEqual(
      expect.arrayContaining(Array.from({ length: 6 }, (_, i) => `bmw-${i}`)),
    );
    const derivative = (id: string) => rows.find((row) => row.id === id)!.vehicle.derivativeId;
    expect(
      personalized.slice(1).every((id, i) => derivative(id) !== derivative(personalized[i]!)),
    ).toBe(true);
    await expect(
      service.feed({ tab: 'FOR_YOU', cursor: first.nextCursor! }, 'someone-else'),
    ).rejects.toThrow('changing accounts');
    search.mockImplementation(async (_request, _excluded, ids: string[]) => ({
      ...empty,
      items: [...ids].reverse().map((listingId) => ({ listingId })),
    }));
    inventory.mockResolvedValueOnce(rows as never).mockResolvedValueOnce(rows as never);
    const home = await service.homeRecommendations('buyer');
    const homepage = home.items.map(({ listingId }) => listingId);
    expect(ranked(homepage)).toEqual(ranked(personalized));
    expect(home.recommendations[homepage[0]!]).toMatchObject({
      position: 1,
      surface: 'web_home',
      algorithmVersion: PERSONALIZATION_VERSION,
    });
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
