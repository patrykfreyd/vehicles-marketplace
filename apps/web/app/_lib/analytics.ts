import { createAnalyticsTracker } from '@vehicles-marketplace/api-client';
import { MarketingAttributionSchema } from '@vehicles-marketplace/analytics-types';
import { apiClient } from './api-client';

const IDENTITY_KEY = 'marketplace.analytics.identity';
const CONSENT_KEY = 'marketplace.analytics.marketing';
const SESSION_KEY = 'marketplace.analytics.session';
export const MARKETING_CONSENT_CHANGED = 'marketplace.marketing-consent-changed';
let lastUrl: string | undefined;

export function marketingConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY) === 'yes';
  } catch {
    return false;
  }
}

export function setMarketingConsent(enabled: boolean) {
  try {
    localStorage.setItem(CONSENT_KEY, enabled ? 'yes' : 'no');
    if (!enabled) {
      lastUrl = undefined;
      analytics.clearAttribution();
    }
    window.dispatchEvent(new Event(MARKETING_CONSENT_CHANGED));
  } catch {
    // Storage may be unavailable in a private browsing context.
  }
}

function captureAttribution() {
  if (lastUrl === window.location.href) return;
  const initial = lastUrl === undefined;
  lastUrl = window.location.href;
  const url = new URL(lastUrl);
  const utm = (key: string) => url.searchParams.get(key)?.trim().slice(0, 128) || undefined;
  const referrer = initial && document.referrer ? new URL(document.referrer) : undefined;
  const external = referrer && referrer.origin !== url.origin ? referrer.hostname : undefined;
  const source = utm('utm_source') ?? external?.slice(0, 128);
  const medium = utm('utm_medium') ?? (external ? 'referral' : undefined);
  const campaign = utm('utm_campaign');
  if (!source && !medium && !campaign) return;
  const result = MarketingAttributionSchema.safeParse({
    source,
    medium,
    campaign,
    referrer: external,
  });
  return result.data;
}

export const analytics = createAnalyticsTracker({
  platform: 'web',
  deviceType: () =>
    /iPad|Tablet/i.test(navigator.userAgent)
      ? 'tablet'
      : /Mobi|Android/i.test(navigator.userAgent)
        ? 'mobile'
        : 'desktop',
  loadIdentity: async () => JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? 'null'),
  saveIdentity: async (identity) => localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity)),
  sessionStorage: {
    read: () => {
      try {
        return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') ?? undefined;
      } catch {
        return undefined;
      }
    },
    write: (session) => {
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch {
        // Keep the in-memory session if storage is unavailable.
      }
    },
  },
  marketing: { consent: marketingConsent, capture: captureAttribution },
  send: async (events) => {
    const { response } = await apiClient.POST('/api/v1/analytics/events', {
      body: { events },
      keepalive: true,
    });
    return response.status;
  },
});
export const track = analytics.track;
