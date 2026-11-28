import {
  appendFeed,
  mutateSavedState,
  MAX_FEED_CARDS,
  preloadUrls,
  signalDiscover,
  subscribeDiscover,
  type FeedEntry,
} from './discover';
import type { DiscoverResponse } from '@vehicles-marketplace/validation';

function page(start: number): DiscoverResponse {
  const ids = Array.from({ length: 20 }, (_, i) => String(start + i));
  return {
    items: ids.map((listingId) => ({ listingId })),
    cards: Object.fromEntries(
      ids.map((id) => [
        id,
        {
          media: [
            {
              status: 'DONE',
              category: 'EXTERIOR',
              mediumUrl: `/medium-${id}`,
              originalUrl: `/original-${id}`,
            },
          ],
          sellerType: 'PRIVATE',
          priceAssessment: null,
        },
      ]),
    ),
    page: 1,
    pageSize: 20,
    total: 300,
    totalPages: 15,
    nextCursor: 'next',
  } as DiscoverResponse;
}
describe('Discover bounded client data', () => {
  it('updates immediately, persists the intended action, and restores both flags after failure', async () => {
    const before = { liked: false, watched: true };
    const update = jest.fn();
    const persist = jest.fn().mockRejectedValue(new Error('offline'));
    const saving = mutateSavedState(before, 'like', persist, update);
    expect(update).toHaveBeenNthCalledWith(1, { liked: true, watched: true });
    expect(persist).toHaveBeenCalledWith(true);
    await expect(saving).rejects.toThrow('offline');
    expect(update).toHaveBeenLastCalledWith(before);
    const unwatch = jest.fn().mockResolvedValue({ liked: false, watched: false });
    await mutateSavedState(before, 'watch', unwatch, update);
    expect(unwatch).toHaveBeenCalledWith(false);
    expect(update).toHaveBeenLastCalledWith({ liked: false, watched: false });
  });
  it('keeps at most 60 records after 240 swipes without losing saved state', () => {
    let entries: FeedEntry[] = [];
    let removed = 0;
    for (let i = 0; i < 240; i += 20) {
      const result = appendFeed(entries, page(i), { [i]: { liked: true, watched: false } });
      entries = result.entries;
      removed += result.removed;
      expect(entries.length).toBeLessThanOrEqual(MAX_FEED_CARDS);
      expect(entries.find((e) => e.item.listingId === String(i))?.saved?.liked).toBe(true);
    }
    expect(removed).toBe(180);
    expect(entries[0]?.item.listingId).toBe('180');
  });
  it('deduplicates page retries and prefetches only current +/-1 processed images', () => {
    const first = appendFeed([], page(0), {}).entries;
    expect(appendFeed(first, page(0), {}).entries).toHaveLength(20);
    expect(preloadUrls(first, 10)).toEqual(['/medium-9', '/medium-10', '/medium-11']);
    expect(preloadUrls(first, 0)).toEqual(['/medium-0', '/medium-1']);
    first[0]!.card.media[0]!.mediumUrl = null;
    expect(preloadUrls(first, 0)).toEqual(['/medium-1']);
  });
  it('emits signals without retaining a queue', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeDiscover(listener);
    signalDiscover({ type: 'CAR_IMPRESSION', listingId: '1', sessionId: 'test' });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    signalDiscover({ type: 'CAR_SKIPPED', listingId: '1', sessionId: 'test' });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
