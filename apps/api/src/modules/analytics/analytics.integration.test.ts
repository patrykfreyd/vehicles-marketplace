import { afterEach, describe, expect, it } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import {
  AnalyticsBatchSchema,
  type AnalyticsEventInput,
} from '@vehicles-marketplace/analytics-types';
import { createId } from '@vehicles-marketplace/utils';
import { AnalyticsService } from './analytics.service';

const service = new AnalyticsService(db);
const anonymousId = createId('anon');
const userId = createId('usr');
const sessionId = createId('as');
const visit = Date.now() - 60_000;

function event(
  eventName: AnalyticsEventInput['eventName'],
  offset: number,
  fields: Partial<AnalyticsEventInput> = {},
): AnalyticsEventInput {
  return {
    id: createId('evt'),
    eventName,
    occurredAt: new Date(visit + offset).toISOString(),
    sessionId,
    anonymousId,
    ...fields,
  };
}

describe('analytics validation', () => {
  it('rejects unknown events and caps properties by UTF-8 size', () => {
    expect(AnalyticsBatchSchema.safeParse({ events: [event('LISTING_VIEW', 0)] }).success).toBe(
      true,
    );
    expect(
      AnalyticsBatchSchema.safeParse({
        events: [{ ...event('LISTING_VIEW', 0), eventName: 'listingViewed' }],
      }).success,
    ).toBe(false);
    expect(
      AnalyticsBatchSchema.safeParse({
        events: [event('LISTING_VIEW', 0, { properties: { data: '£'.repeat(1100) } })],
      }).success,
    ).toBe(false);
  });
});

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')('analytics with Postgres', () => {
  afterEach(async () => {
    await db.analyticsEvent.deleteMany({ where: { anonymousId } });
    await db.anonymousIdentityLink.deleteMany({ where: { anonymousId } });
    await db.userAcquisition.deleteMany({ where: { anonymousId } });
  });

  it('joins a recommendation impression and click to a later enquiry on its listing', async () => {
    const placement = {
      recommendationId: `${createId('rec')}_5`,
      listingId: createId('lst'),
      properties: { algorithmVersion: 'weighted-v1', position: 5, surface: 'web_home' },
    };
    const events = AnalyticsBatchSchema.parse({
      events: [
        event('RECOMMENDATION_IMPRESSION', 0, placement),
        event('RECOMMENDATION_CLICK', 1, placement),
        event('RECOMMENDATION_LIKE', 2, placement),
        event('RECOMMENDATION_WATCH', 3, placement),
        event('RECOMMENDATION_ENQUIRY', 4, { ...placement, sessionId: createId('as') }),
      ],
    }).events;
    await service.ingest(events, userId);
    const journey = await db.analyticsEvent.findMany({
      where: { recommendationId: placement.recommendationId },
      orderBy: { occurredAt: 'asc' },
    });
    expect(journey.map(({ eventName }) => eventName)).toEqual(
      events.map(({ eventName }) => eventName),
    );
    for (const step of journey) expect(step).toMatchObject({ ...placement, userId });
    await expect(
      service.ingest(
        [
          event('RECOMMENDATION_ENQUIRY', 5, {
            ...placement,
            properties: { ...placement.properties, position: 2 },
          }),
        ],
        userId,
      ),
    ).rejects.toThrow('placement context');
  });

  it('stitches a batched journey without rewriting history and preserves first-touch attribution', async () => {
    const firstTouch = {
      marketingConsent: true,
      attribution: { source: 'affiliate', medium: 'referral' },
    };
    const views = [
      event('SEARCH_PERFORMED', 0, { searchId: createId('srch'), ...firstTouch }),
      event('LISTING_VIEW', 1, { listingId: createId('lst'), ...firstTouch }),
      event('LISTING_VIEW', 2, { listingId: createId('lst'), ...firstTouch }),
    ];
    await service.ingest(views);
    const before = await db.analyticsEvent.findMany({
      where: { anonymousId },
      orderBy: { occurredAt: 'asc' },
    });
    expect(before).toHaveLength(3);
    const register = event('REGISTER', 3, { actor: userId, ...firstTouch });
    const otherSession = createId('as');
    const later = event('WATCHLIST_ADD', 4, {
      actor: userId,
      sessionId: otherSession,
      marketingConsent: true,
      attribution: { source: 'newsletter', medium: 'email', campaign: 'winter' },
    });
    const privateVisit = event('MESSAGE_STARTED', 5, {
      marketingConsent: false,
      attribution: { source: 'hidden' },
    });
    await service.ingest([later, privateVisit, register, ...views], userId);
    const identity = await db.anonymousIdentityLink.findUniqueOrThrow({
      where: { anonymousId_userId: { anonymousId, userId } },
    });
    const journey = await db.analyticsEvent.findMany({
      where: { OR: [{ userId }, { anonymousId: identity.anonymousId, userId: null }] },
      orderBy: { occurredAt: 'asc' },
    });
    expect(journey.slice(0, 3)).toEqual(before);
    expect(journey.slice(3).map(({ eventName }) => eventName)).toEqual([
      'REGISTER',
      'WATCHLIST_ADD',
      'MESSAGE_STARTED',
    ]);
    expect(journey[4]).toMatchObject({
      userId,
      sessionId: otherSession,
      source: 'newsletter',
      medium: 'email',
      campaign: 'winter',
    });
    expect(journey[5]).toMatchObject({ source: null, medium: null, campaign: null });
    expect(await db.userAcquisition.findUniqueOrThrow({ where: { userId } })).toMatchObject({
      anonymousId,
      firstTouchSource: 'affiliate',
      firstTouchMedium: 'referral',
    });
    await expect(
      service.ingest([event('LIKE', 6, { actor: createId('usr') })], userId),
    ).rejects.toThrow('Analytics session changed');
  });
});
