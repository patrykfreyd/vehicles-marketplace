'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { AnalyticsDimensions } from '@vehicles-marketplace/analytics-types';
import {
  analytics,
  marketingConsent,
  MARKETING_CONSENT_CHANGED,
  setMarketingConsent,
  track,
} from '../_lib/analytics';
import { useSession } from '../_lib/auth-client';

export function AnalyticsLifecycle() {
  const { data, isPending } = useSession();
  const userId = data?.user.id ?? null;
  useEffect(() => {
    if (!isPending) void analytics.identify(userId);
  }, [isPending, userId]);
  useEffect(() => {
    function flush() {
      if (document.visibilityState === 'hidden') void analytics.flush();
    }
    const onPageHide = () => void analytics.flush();
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);
  return null;
}

export function PageView({
  pageType,
  catalogueId,
  dimensions,
}: {
  pageType: string;
  catalogueId?: string;
  dimensions?: AnalyticsDimensions;
}) {
  const tracked = useRef<string | undefined>(undefined);
  useEffect(() => {
    const key = JSON.stringify([pageType, catalogueId, dimensions]);
    if (tracked.current === key) return;
    tracked.current = key;
    track('PAGE_VIEW', {
      ...dimensions,
      properties: { pageType, catalogueId: catalogueId ?? null },
    });
  }, [pageType, catalogueId, dimensions]);
  return null;
}

function subscribeConsent(callback: () => void) {
  window.addEventListener(MARKETING_CONSENT_CHANGED, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(MARKETING_CONSENT_CHANGED, callback);
    window.removeEventListener('storage', callback);
  };
}

export function MarketingConsent() {
  const enabled = useSyncExternalStore(subscribeConsent, marketingConsent, () => false);
  return (
    <label className="inline-flex items-center gap-2">
      <input
        type="checkbox"
        checked={enabled}
        onChange={(e) => setMarketingConsent(e.target.checked)}
      />
      Allow marketing attribution
    </label>
  );
}
