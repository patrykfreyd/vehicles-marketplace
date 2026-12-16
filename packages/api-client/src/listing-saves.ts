import { useEffect, useRef, useState } from 'react';
import {
  SavedStateSchema,
  SavedStatesResponseSchema,
  type RecommendationContext,
  type SavedState,
} from '@vehicles-marketplace/validation';
import type { AnalyticsDimensions } from '@vehicles-marketplace/analytics-types';
import type { createApiClient } from './index';
import { trackRecommendation, type Track } from './analytics';

export function useListingSaves(
  api: ReturnType<typeof createApiClient>,
  listingId: string,
  dimensions: AnalyticsDimensions,
  track: Track,
  recommendation?: RecommendationContext,
) {
  const [state, setState] = useState<SavedState>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .POST('/api/v1/discover/saved-state', {
        body: { listingIds: [listingId] },
        signal: controller.signal,
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.response.ok) throw new Error();
        setState(
          SavedStatesResponseSchema.parse(result.data).states[listingId] ?? {
            liked: false,
            watched: false,
          },
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load saved status.');
      });
    return () => controller.abort();
  }, [api, listingId]);

  async function toggle(kind: 'like' | 'watch') {
    if (!state || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const path = kind === 'like' ? '/api/v1/listings/{id}/like' : '/api/v1/listings/{id}/watch';
    const enable = !(kind === 'like' ? state.liked : state.watched);
    const options = { params: { path: { id: listingId } } };
    try {
      const result = enable ? await api.POST(path, options) : await api.DELETE(path, options);
      if (!result.response.ok) throw new Error();
      const saved = SavedStateSchema.parse(result.data);
      setState(saved);
      if (enable && (kind === 'like' ? saved.liked : saved.watched)) {
        track(kind === 'like' ? 'LIKE' : 'WATCHLIST_ADD', dimensions);
        trackRecommendation(
          track,
          kind === 'like' ? 'RECOMMENDATION_LIKE' : 'RECOMMENDATION_WATCH',
          recommendation,
          dimensions,
        );
      }
    } catch {
      setError('Could not update saved status. Please try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { state, busy, error, toggle };
}
