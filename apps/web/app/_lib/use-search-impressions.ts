'use client';

import { useEffect, useRef, useState } from 'react';
import { createImpressionBatcher } from '@vehicles-marketplace/api-client';
import { apiClient } from './api-client';

export function useSearchImpressions(resultsKey: string) {
  const container = useRef<HTMLDivElement>(null);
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
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-listing-id');
          if (id && entry.intersectionRatio >= 0.5 && document.visibilityState === 'visible') {
            batcher.add(id);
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
  }, [batcher, resultsKey]);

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
