import type {
  DiscoverResponse,
  RecommendationContext,
  SavedState,
} from '@vehicles-marketplace/validation';

export type FeedEntry = {
  item: DiscoverResponse['items'][number];
  card: DiscoverResponse['cards'][string];
  saved?: SavedState;
  recommendation?: RecommendationContext;
};

export async function mutateSavedState(
  before: SavedState,
  kind: 'like' | 'watch',
  persist: (enabled: boolean) => Promise<SavedState>,
  update: (state: SavedState) => void,
) {
  const field = kind === 'like' ? 'liked' : 'watched';
  const next = { ...before, [field]: !before[field] };
  update(next);
  try {
    const saved = await persist(next[field]);
    update(saved);
    return saved;
  } catch (error) {
    update(before);
    throw error;
  }
}
export const MAX_FEED_CARDS = 60;
export function appendFeed(
  current: FeedEntry[],
  response: DiscoverResponse,
  states: Record<string, SavedState>,
) {
  const known = new Set(current.map((e) => e.item.listingId));
  const additions = response.items
    .filter((item) => !known.has(item.listingId) && response.cards[item.listingId])
    .map((item) => ({
      item,
      card: response.cards[item.listingId]!,
      saved: states[item.listingId],
      recommendation: response.recommendations?.[item.listingId],
    }));
  const combined = [...current, ...additions];
  const removed = Math.max(0, combined.length - MAX_FEED_CARDS);
  return { entries: combined.slice(removed), removed };
}
export function preloadUrls(entries: FeedEntry[], index: number) {
  return [
    ...new Set(
      entries.slice(Math.max(0, index - 1), index + 2).flatMap(({ card }) =>
        ['EXTERIOR', 'INTERIOR'].flatMap((group) => {
          const photo = card.media.find((m) => m.category === group && m.status === 'DONE');
          const url = photo?.mediumUrl ?? photo?.thumbnailUrl;
          return url ? [url] : [];
        }),
      ),
    ),
  ];
}

export type DiscoverSignal =
  | { type: 'DISCOVER_SESSION_STARTED'; tab: string; sessionId: string }
  | { type: 'CAR_IMPRESSION' | 'CAR_SKIPPED'; listingId: string; sessionId: string };
// Plan 27 can subscribe here; browsing does not retain an ever-growing event queue.
const listeners = new Set<(event: DiscoverSignal) => void>();
export function subscribeDiscover(listener: (event: DiscoverSignal) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function signalDiscover(event: DiscoverSignal) {
  listeners.forEach((listener) => listener(event));
}
