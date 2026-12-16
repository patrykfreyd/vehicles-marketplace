import {
  ANALYTICS_BATCH_SIZE,
  AnalyticsEventSchema,
  type AnalyticsDimensions,
  type AnalyticsEventInput,
  type AnalyticsEventName,
  type MarketingAttribution,
} from '@vehicles-marketplace/analytics-types';
import { createId } from '@vehicles-marketplace/utils';
import {
  normalizeAnalyticsSearch,
  type RecommendationContext,
  type SearchRequest,
} from '@vehicles-marketplace/validation';

export type AnalyticsDetails = AnalyticsDimensions & {
  properties?: AnalyticsEventInput['properties'];
};
export type Track = (name: AnalyticsEventName, details?: AnalyticsDetails) => void;

export function recommendationParams(context?: RecommendationContext) {
  return context ? { ...context, position: String(context.position) } : undefined;
}

export function trackRecommendation(
  track: Track,
  event: Extract<AnalyticsEventName, `RECOMMENDATION_${string}`>,
  context: RecommendationContext | undefined,
  dimensions: AnalyticsDimensions,
  properties?: AnalyticsDetails['properties'],
) {
  if (!context) return;
  const { recommendationId, ...metadata } = context;
  track(event, { ...dimensions, recommendationId, properties: { ...properties, ...metadata } });
}

export function startListingDwell(track: Track, dimensions: AnalyticsDimensions) {
  const start = Date.now();
  const timer = setTimeout(() => {
    track('LISTING_DWELL', { ...dimensions, properties: { durationMs: Date.now() - start } });
  }, 60_001);
  return () => clearTimeout(timer);
}

export function detailDimensions(detail: {
  listing: { id: string };
  vehicle: { id: string };
  derivative: { id: string } | null;
  generation: { id: string } | null;
  model: { id: string } | null;
  make: { id: string } | null;
}): AnalyticsDimensions {
  return {
    listingId: detail.listing.id,
    vehicleId: detail.vehicle.id,
    derivativeId: detail.derivative?.id,
    generationId: detail.generation?.id,
    modelId: detail.model?.id,
    makeId: detail.make?.id,
  };
}

export function trackDetailPhoto(
  track: Track,
  dimensions: AnalyticsDimensions,
  group: string,
  position: number,
) {
  if (group === 'EXTERIOR' || group === 'INTERIOR')
    track(group === 'EXTERIOR' ? 'PHOTO_EXTERIOR_VIEW' : 'PHOTO_INTERIOR_VIEW', {
      ...dimensions,
      properties: { position },
    });
}

export function trackDetailSection(track: Track, dimensions: AnalyticsDimensions, section: string) {
  if (section === 'Specification') track('SPECIFICATIONS_VIEWED', dimensions);
  if (section === 'History') track('HISTORY_VIEWED', dimensions);
}

type Identity = { anonymousId: string; userId: string | null };
type AnalyticsSession = {
  id: string;
  anonymousId: string;
  lastActivity: number;
  attribution?: MarketingAttribution;
};
type Options = {
  platform: 'web' | 'mobile';
  deviceType: () => AnalyticsEventInput['deviceType'];
  random?: () => number;
  loadIdentity: () => Promise<Identity | null>;
  saveIdentity: (identity: Identity) => Promise<unknown>;
  sessionStorage?: {
    read: () => AnalyticsSession | undefined;
    write: (session: AnalyticsSession) => void;
  };
  marketing?: { consent: () => boolean; capture: () => MarketingAttribution | undefined };
  send: (events: AnalyticsEventInput[]) => Promise<number>;
};
const FLUSH_INTERVAL = 3_000;
const SESSION_TIMEOUT = 30 * 60_000;
const MAX_PENDING = 10 * ANALYTICS_BATCH_SIZE;

export function createAnalyticsTracker(options: Options) {
  let identity: Identity;
  let identified = false;
  let session: AnalyticsSession | undefined;
  let lastOccurredAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | undefined;
  let failures = 0;
  const pending: AnalyticsEventInput[] = [];
  const beforeIdentification: [AnalyticsEventName, AnalyticsDetails | undefined, number][] = [];
  const ready = Promise.resolve()
    .then(options.loadIdentity)
    .catch(() => null);
  let identityUpdates = Promise.resolve();

  function schedule() {
    if (pending.length && !timer) timer = setTimeout(() => void flush(), FLUSH_INTERVAL);
  }

  async function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (sending) return sending;
    if (!pending.length) return;

    sending = (async () => {
      while (pending.length) {
        const batch = pending.splice(0, ANALYTICS_BATCH_SIZE);
        const current = batch.filter(
          (event) => event.actor === null || event.actor === identity.userId,
        );
        if (!current.length) continue;
        const consent = options.marketing?.consent() ?? false;
        const events = consent
          ? current
          : current.map((event) => ({
              ...event,
              marketingConsent: false,
              attribution: undefined,
            }));
        try {
          const status = await options.send(events);
          if (status >= 500 || status === 429) throw new Error('Retry analytics batch');
          failures = 0;
        } catch {
          if (++failures <= 3) {
            pending.unshift(...current);
            schedule();
            return;
          }
          failures = 0;
        }
      }
    })();
    try {
      await sending;
    } finally {
      sending = undefined;
      schedule();
    }
  }

  function add(name: AnalyticsEventName, details: AnalyticsDetails | undefined, now: number) {
    const consent = options.marketing?.consent() ?? false;
    const started = !session || now - session.lastActivity >= SESSION_TIMEOUT;
    if (!session || started)
      session = {
        id: createId('as', options.random),
        anonymousId: identity.anonymousId,
        lastActivity: now,
      };
    session.lastActivity = now;
    if (consent) {
      session.attribution = options.marketing?.capture() ?? session.attribution;
    } else {
      session.attribution = undefined;
    }
    options.sessionStorage?.write(session);
    const context = {
      anonymousId: identity.anonymousId,
      actor: identity.userId,
      sessionId: session.id,
      platform: options.platform,
      deviceType: options.deviceType(),
      marketingConsent: consent,
      attribution: session.attribution,
    };
    function enqueue(eventName: AnalyticsEventName, data?: AnalyticsDetails) {
      lastOccurredAt = Math.max(now, lastOccurredAt + 1);
      const event = AnalyticsEventSchema.safeParse({
        ...data,
        ...context,
        eventName,
        id: createId('evt', options.random),
        occurredAt: new Date(lastOccurredAt).toISOString(),
      });
      if (event.success && pending.length < MAX_PENDING) pending.push(event.data);
    }
    if (started) enqueue('SESSION_STARTED');
    if (name !== 'SESSION_STARTED') enqueue(name, details);
    if (pending.length >= ANALYTICS_BATCH_SIZE) void flush();
    else schedule();
  }

  const track: Track = (name, details) => {
    const now = Date.now();
    if (identified) add(name, details, now);
    else if (beforeIdentification.length < MAX_PENDING)
      beforeIdentification.push([name, details, now]);
  };

  function identify(userId: string | null, event?: 'REGISTER' | 'LOGIN') {
    identityUpdates = identityUpdates.then(async () => {
      const previous = identified ? identity : await ready;
      const changed = userId !== previous?.userId;
      const rotate = Boolean(changed && previous?.userId);
      if (!identified || changed) {
        identity = {
          anonymousId:
            !rotate && previous ? previous.anonymousId : createId('anon', options.random),
          userId,
        };
        if (!identified) {
          const persisted = options.sessionStorage?.read();
          if (persisted?.anonymousId === identity.anonymousId) session = persisted;
        } else if (rotate) session = undefined;
        identified = true;
        void options.saveIdentity(identity).catch(() => {});
      }
      for (const [name, details, now] of beforeIdentification.splice(0)) add(name, details, now);
      if (userId && (event || (previous && changed))) {
        add(event ?? 'LOGIN', undefined, Date.now());
        void flush();
      }
    });
    return identityUpdates;
  }

  function clearAttribution() {
    if (session) {
      session.attribution = undefined;
      options.sessionStorage?.write(session);
    }
    for (const event of pending) {
      event.attribution = undefined;
      event.marketingConsent = false;
    }
  }

  return { track, identify, flush, clearAttribution };
}

export function trackSearch(
  track: Track,
  results: { searchId: string; total: number; page: number; pageSize: number },
  mode: string,
  filters?: Partial<SearchRequest>,
) {
  // Loading another page continues the same search.
  if (results.page !== 1) return;
  const criteria = filters && normalizeAnalyticsSearch(filters);
  const fits = criteria && encodeURIComponent(JSON.stringify(criteria)).length <= 1800;
  const advanced = criteria && Object.keys(criteria).some((key) => key !== 'query');
  const details = {
    searchId: results.searchId,
    makeId: criteria?.makeIds?.length === 1 ? criteria.makeIds[0] : undefined,
    modelId: criteria?.modelIds?.length === 1 ? criteria.modelIds[0] : undefined,
    generationId: criteria?.generationIds?.length === 1 ? criteria.generationIds[0] : undefined,
    derivativeId: criteria?.derivativeIds?.length === 1 ? criteria.derivativeIds[0] : undefined,
    properties: {
      total: results.total,
      page: results.page,
      mode,
      searchType: mode === 'regular' ? (advanced ? 'ADVANCED' : 'STANDARD') : 'AI_SEARCH',
      ...(fits && { criteria }),
    },
  };
  track('SEARCH_PERFORMED', details);
  if (!results.total) track('SEARCH_ZERO_RESULTS', details);
}

export function aiSearchUsage(response: Response) {
  try {
    return JSON.parse(response.headers.get('X-AI-Usage') ?? '{}') as Record<
      string,
      number | string | null
    >;
  } catch {
    return {};
  }
}
