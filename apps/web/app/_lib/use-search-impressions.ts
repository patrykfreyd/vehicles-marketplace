'use client';

import { useEffect, useRef, useState } from 'react';
import { createImpressionBatcher } from '@vehicles-marketplace/api-client';
import { apiClient } from './api-client';

export function useSearchImpressions(
  resultsKey: string,
  searchId?: string,
  onImpression?: (listingId: string) => void,
) {
  const container = useRef<HTMLDivElement>(null);
  const tracked = useRef<{ searchId?: string; ids: Set<string> }>({ ids: new Set() });
  const [batcher] = useState(() =>
    createImpressionBatcher((listingIds) =>
      apiClient.POST('/api/v1/listings/impressions', {
        body: { surface: 'search', listingIds },
        keepalive: true,
      }),
    ),
  );

  useEffect(() => {
    const cards = container.current?.querySelectorAll('[data-listing-id]');
    if (!cards || !('IntersectionObserver' in window)) return;
    if (tracked.current.searchId !== searchId) tracked.current = { searchId, ids: new Set() };
    const { ids } = tracked.current;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-listing-id');
          if (id && entry.intersectionRatio >= 0.5 && document.visibilityState === 'visible') {
            batcher.add(id);
            if (searchId && !ids.has(id)) {
              ids.add(id);
              onImpression?.(id);
            }
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.5 },
    );
    const observeVisibleTab = () => {
      observer.disconnect();
      if (document.visibilityState === 'visible') cards.forEach((card) => observer.observe(card));
    };
    observeVisibleTab();
    document.addEventListener('visibilitychange', observeVisibleTab);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', observeVisibleTab);
    };
  }, [batcher, onImpression, resultsKey, searchId]);

  useEffect(() => {
    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') batcher.flush();
    };
    document.addEventListener('visibilitychange', flushOnHide);
    return () => {
      document.removeEventListener('visibilitychange', flushOnHide);
      batcher.flush();
    };
  }, [batcher]);

  return container;
}
