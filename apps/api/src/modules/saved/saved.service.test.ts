import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import { SavedService, SAVED_LIMITS } from './saved.service';
import type { SearchService } from '../search/search.service';

vi.mock('@vehicles-marketplace/db', async (original) => ({
  ...(await original<typeof import('@vehicles-marketplace/db')>()),
  db: {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    like: { findMany: vi.fn(), count: vi.fn() },
    watchlist: { findMany: vi.fn(), count: vi.fn() },
    listing: { findUnique: vi.fn() },
    listingMetricsDaily: { upsert: vi.fn() },
    listingMetricsHourly: { upsert: vi.fn() },
    recentlyViewed: { findMany: vi.fn(), upsert: vi.fn() },
    collection: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    collectionItem: { findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    savedSearch: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

const search = vi.fn();
const service = new SavedService({ search } as unknown as SearchService);
const emptySearch = {
  searchId: 'srch_a',
  items: [],
  page: 1,
  pageSize: 20,
  total: 0,
  totalPages: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  search.mockResolvedValue(emptySearch);
  vi.mocked(db.collection.count).mockResolvedValue(0);
  vi.mocked(db.savedSearch.count).mockResolvedValue(0);
});

describe('SavedService', () => {
  it('upserts repeated views by user and listing so they reorder without duplicates', async () => {
    vi.mocked(db.$transaction).mockImplementation(async (callback) => callback(db));
    vi.mocked(db.$executeRaw).mockResolvedValue(1);
    vi.mocked(db.listing.findUnique).mockResolvedValue({
      sellerId: 'usr_seller',
      status: 'LIVE',
    } as never);
    vi.mocked(db.recentlyViewed.upsert).mockResolvedValue({
      id: 'rvw_a',
      userId: 'usr_a',
      listingId: 'lst_a',
      viewedAt: new Date(),
    } as never);
    await service.recordView('usr_a', 'lst_a');
    await service.recordView('usr_a', 'lst_a');
    expect(db.recentlyViewed.upsert).toHaveBeenCalledTimes(2);
    expect(db.listingMetricsDaily.upsert).toHaveBeenCalledTimes(2);
    expect(db.listingMetricsHourly.upsert).toHaveBeenCalledTimes(2);
    expect(db.recentlyViewed.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { userId_listingId: { userId: 'usr_a', listingId: 'lst_a' } },
        update: { viewedAt: expect.any(Date) },
      }),
    );
  });

  it('enforces confirmed collection and saved-search limits with toast-ready messages', async () => {
    vi.mocked(db.collection.count).mockResolvedValue(SAVED_LIMITS.collections);
    await expect(service.createCollection('usr_a', 'One too many')).rejects.toThrow('up to 20');
    vi.mocked(db.savedSearch.count).mockResolvedValue(SAVED_LIMITS.savedSearches);
    await expect(
      service.createSavedSearch('usr_a', {
        name: 'Too many',
        filters: { sort: 'RELEVANCE', page: 1, pageSize: 20 },
      }),
    ).rejects.toThrow('up to 50');
  });

  it('defaults saved-search notifications on and delegates a run to SearchService', async () => {
    const now = new Date();
    vi.mocked(db.savedSearch.create).mockResolvedValue({
      id: 'ssr_a',
      userId: 'usr_a',
      name: 'BMW',
      filters: { query: 'BMW', sort: 'RELEVANCE', page: 1, pageSize: 20 },
      notificationsEnabled: true,
      lastNotifiedAt: null,
      createdAt: now,
    });
    const created = await service.createSavedSearch('usr_a', {
      name: 'BMW',
      filters: { query: 'BMW', sort: 'RELEVANCE', page: 1, pageSize: 20 },
    });
    expect(created.notificationsEnabled).toBe(true);
    expect(db.savedSearch.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ notificationsEnabled: true }) }),
    );
    vi.mocked(db.savedSearch.findFirst).mockResolvedValue({
      id: 'ssr_a',
      userId: 'usr_a',
      name: 'BMW',
      filters: created.filters,
      notificationsEnabled: true,
      lastNotifiedAt: null,
      createdAt: now,
    });
    await service.runSavedSearch('usr_a', 'ssr_a');
    expect(search).toHaveBeenLastCalledWith(created.filters, undefined, undefined, 'usr_a');
  });

  it('scopes collection changes to the authenticated owner and makes adds idempotent', async () => {
    vi.mocked(db.collection.findFirst).mockResolvedValue({ id: 'col_a' } as never);
    vi.mocked(db.collectionItem.findUnique).mockResolvedValue({ id: 'cli_a' } as never);
    await expect(service.addCollectionItem('usr_a', 'col_a', 'lst_a')).resolves.toEqual({
      collectionId: 'col_a',
      listingId: 'lst_a',
      added: true,
    });
    expect(db.collection.findFirst).toHaveBeenCalledWith({
      where: { id: 'col_a', userId: 'usr_a' },
      select: { id: true },
    });
    expect(db.collectionItem.create).not.toHaveBeenCalled();
    vi.mocked(db.collection.findFirst).mockResolvedValue(null);
    await expect(service.removeCollectionItem('usr_b', 'col_a', 'lst_a')).rejects.toThrow(
      'Collection not found',
    );
  });
});
