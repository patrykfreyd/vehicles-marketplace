import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsEventInput } from '@vehicles-marketplace/analytics-types';
import { createId } from '@vehicles-marketplace/utils';
import {
  RecommendationQuerySchema,
  type RecommendationContext,
} from '@vehicles-marketplace/validation';
import {
  createAnalyticsTracker,
  recommendationParams,
  startListingDwell,
  trackRecommendation,
} from './analytics';

afterEach(() => vi.useRealTimers());

describe('analytics tracker', () => {
  it('preserves a placement through navigation and later conversion', () => {
    const context: RecommendationContext = {
      recommendationId: `${createId('rec')}_5`,
      algorithmVersion: 'weighted-v1',
      position: 5,
      surface: 'discover_for_you',
    };
    const dimensions = { listingId: 'lst_example' };
    const track = vi.fn();
    trackRecommendation(track, 'RECOMMENDATION_IMPRESSION', context, dimensions);
    trackRecommendation(track, 'RECOMMENDATION_CLICK', context, dimensions);
    const query = new URLSearchParams(recommendationParams(context));
    const later = RecommendationQuerySchema.parse(Object.fromEntries(query));
    trackRecommendation(track, 'RECOMMENDATION_ENQUIRY', later, dimensions, { action: 'viewing' });
    query.set('position', '4');
    expect(RecommendationQuerySchema.safeParse(Object.fromEntries(query)).success).toBe(false);

    const { recommendationId, ...properties } = context;
    expect(track.mock.calls).toEqual([
      ['RECOMMENDATION_IMPRESSION', { ...dimensions, recommendationId, properties }],
      ['RECOMMENDATION_CLICK', { ...dimensions, recommendationId, properties }],
      [
        'RECOMMENDATION_ENQUIRY',
        { ...dimensions, recommendationId, properties: { ...properties, action: 'viewing' } },
      ],
    ]);
  });

  it('emits dwell only after a full minute and cancels when the view closes', async () => {
    vi.useFakeTimers();
    const track = vi.fn();
    const dimensions = { listingId: 'lst_example' };
    const stop = startListingDwell(track, dimensions);
    await vi.advanceTimersByTimeAsync(60_000);
    stop();
    await vi.advanceTimersByTimeAsync(1);
    expect(track).not.toHaveBeenCalled();
    startListingDwell(track, dimensions);
    await vi.advanceTimersByTimeAsync(60_001);
    expect(track).toHaveBeenCalledWith('LISTING_DWELL', {
      ...dimensions,
      properties: { durationMs: 60_001 },
    });
  });

  it('reads new campaign parameters when tracking an event, even if an earlier batch flushes first', async () => {
    let source = 'partner';
    const capture = vi.fn(() => ({ source }));
    const send = vi.fn<(events: AnalyticsEventInput[]) => Promise<number>>().mockResolvedValue(204);
    const tracker = createAnalyticsTracker({
      platform: 'web',
      deviceType: () => 'desktop',
      loadIdentity: async () => null,
      saveIdentity: async () => {},
      marketing: { consent: () => true, capture },
      send,
    });
    await tracker.identify(null);
    tracker.track('PAGE_VIEW');
    source = 'newsletter';
    await tracker.flush();
    expect(capture).toHaveBeenCalledTimes(1);
    tracker.track('LISTING_VIEW');
    await tracker.flush();
    expect(send.mock.calls.map(([events]) => events.at(-1)?.attribution?.source)).toEqual([
      'partner',
      'newsletter',
    ]);
  });

  it('batches pending anonymous activity with registration and keeps retry IDs stable', async () => {
    vi.useFakeTimers();
    const send = vi
      .fn<(events: AnalyticsEventInput[]) => Promise<number>>()
      .mockResolvedValueOnce(503)
      .mockResolvedValue(204);
    const tracker = createAnalyticsTracker({
      platform: 'web',
      deviceType: () => 'desktop',
      loadIdentity: async () => null,
      saveIdentity: async () => {},
      send,
    });
    await tracker.identify(null);
    tracker.track('SEARCH_PERFORMED');
    tracker.track('LISTING_VIEW');
    await tracker.identify('usr_example', 'REGISTER');
    await vi.advanceTimersByTimeAsync(3_000);

    expect(send).toHaveBeenCalledTimes(2);
    const batch = send.mock.calls[0]![0];
    expect(send.mock.calls[1]![0]).toEqual(batch);
    expect(batch.map(({ eventName }) => eventName)).toEqual([
      'SESSION_STARTED',
      'SEARCH_PERFORMED',
      'LISTING_VIEW',
      'REGISTER',
    ]);
    expect(batch.map(({ actor }) => actor)).toEqual([null, null, null, 'usr_example']);
    expect(new Set(batch.map(({ anonymousId }) => anonymousId)).size).toBe(1);
    expect(new Set(batch.map(({ occurredAt }) => occurredAt)).size).toBe(4);
  });
});
