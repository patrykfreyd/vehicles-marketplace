import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsEventInput } from '@vehicles-marketplace/analytics-types';
import { createAnalyticsTracker } from './analytics';

afterEach(() => vi.useRealTimers());

describe('analytics tracker', () => {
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
