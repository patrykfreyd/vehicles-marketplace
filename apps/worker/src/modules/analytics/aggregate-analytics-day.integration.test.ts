import { afterAll, describe, expect, it } from 'vitest';
import { db, type Prisma } from '@vehicles-marketplace/db';
import { aggregateAnalyticsDay } from './aggregate-analytics-day';

describe.skipIf(process.env.WORKER_TEST_HAS_REAL_INFRA !== 'true')(
  'Analytics rollup with Postgres',
  () => {
    const date = new Date('2025-07-14T00:00:00Z');
    const tag = 'fixture-plan28';
    const base = {
      sessionId: tag,
      anonymousId: tag,
      occurredAt: date,
      platform: 'web',
      deviceType: 'desktop',
    };
    const event = (
      eventName: string,
      fields: Partial<Prisma.AnalyticsEventCreateManyInput> = {},
    ) => ({
      ...base,
      ...fields,
      eventName,
      id: `${tag}-${eventName}-${fields.searchId ?? fields.sessionId ?? 'main'}`,
    });

    afterAll(async () => {
      await db.analyticsEvent.deleteMany({ where: { id: { startsWith: tag } } });
      await db.anonymousIdentityLink.deleteMany({ where: { id: tag } });
      await db.marketplaceMetricsDaily.deleteMany({ where: { date } });
      await db.searchMetricsDaily.deleteMany({ where: { date } });
      await db.catalogueMetricsDaily.deleteMany({ where: { date } });
      await db.trafficMetricsDaily.deleteMany({ where: { date } });
      await db.sellerMetricsDaily.deleteMany({ where: { date } });
      await db.aiMetricsDaily.deleteMany({ where: { date } });
    });

    it('counts distinct visitors, paired searches, catalogue traffic and the supporting rollups on replay', async () => {
      await db.anonymousIdentityLink.create({
        data: { id: tag, anonymousId: tag, userId: `${tag}-user` },
      });
      await db.analyticsEvent.createMany({
        data: [
          event('SESSION_STARTED', { occurredAt: new Date('2025-07-12T00:00:00Z') }),
          event('PAGE_VIEW', { makeId: 'fixture-make', properties: { pageType: 'MAKE' } }),
          event('REGISTER', { userId: `${tag}-user` }),
          event('SEARCH_PERFORMED', { searchId: 'gap', properties: { total: 0, mode: 'regular' } }),
          event('SEARCH_ZERO_RESULTS', { searchId: 'gap' }),
          event('SEARCH_PERFORMED', { searchId: 'hit', properties: { total: 4, mode: 'regular' } }),
          event('SEARCH_PERFORMED', { searchId: 'page-2', properties: { total: 4, page: 2 } }),
          event('LISTING_IMPRESSION', { searchId: 'hit', makeId: 'fixture-make' }),
          event('LISTING_VIEW', { listingId: 'fixture-listing' }),
          event('LIKE', { listingId: 'fixture-listing' }),
          event('WATCHLIST_ADD', { listingId: 'fixture-listing' }),
          event('MESSAGE_STARTED', {
            listingId: 'fixture-listing',
            occurredAt: new Date('2025-07-14T01:00:00Z'),
          }),
          event('VIEWING_REQUESTED', { listingId: 'fixture-listing' }),
          event('SELL_STARTED', {
            userId: `${tag}-seller`,
            sessionId: `${tag}-seller`,
            anonymousId: null,
          }),
          event('ADVERT_PUBLISHED', {
            userId: `${tag}-seller`,
            sessionId: `${tag}-seller`,
            anonymousId: null,
            listingId: 'fixture-listing',
          }),
          event('ADVERT_MARKED_SOLD', {
            userId: `${tag}-seller`,
            sessionId: `${tag}-seller`,
            anonymousId: null,
            listingId: 'fixture-listing',
            occurredAt: new Date('2025-07-14T12:00:00Z'),
          }),
          event('AI_SEARCH_STARTED', { properties: { mode: 'finder' } }),
          event('AI_SEARCH_COMPLETED', {
            properties: {
              mode: 'finder',
              latencyMs: 120,
              inputTokens: 60,
              outputTokens: 10,
              estimatedCostUsd: 0.01,
            },
          }),
          event('PAGE_VIEW', {
            sessionId: `${tag}-next-day`,
            occurredAt: new Date('2025-07-15T00:00:00Z'),
          }),
        ],
      });

      await Promise.all([aggregateAnalyticsDay(db, date), aggregateAnalyticsDay(db, date)]);
      expect(
        await db.marketplaceMetricsDaily.findMany({ where: { date, dimension: 'all' } }),
      ).toMatchObject([
        {
          dailyActiveUsers: 2,
          weeklyActiveUsers: 2,
          monthlyActiveUsers: 2,
          newVisitors: 1,
          returningVisitors: 1,
          registrations: 1,
          searchesPerformed: 2,
          searchZeroResultRate: 0.5,
          newListings: 1,
          listingsSold: 1,
          totalImpressions: 1,
          totalViews: 1,
          totalLikes: 1,
          totalWatchlists: 1,
          totalEnquiries: 1,
          totalViewingRequests: 1,
          avgDaysToSale: 0.5,
          avgHoursToFirstEnquiry: 1,
        },
      ]);
      expect(
        await db.searchMetricsDaily.findMany({ where: { date, dimension: 'all' } }),
      ).toMatchObject([
        {
          searchType: 'STANDARD',
          searchCount: 2,
          zeroResultCount: 1,
          avgResultCount: 2,
        },
      ]);
      expect(
        await db.catalogueMetricsDaily.findMany({ where: { date, dimension: 'all' } }),
      ).toMatchObject([
        {
          makeId: 'fixture-make',
          modelId: null,
          generationId: null,
          pageViews: 1,
          searchAppearances: 1,
        },
      ]);
      expect(await db.trafficMetricsDaily.findUnique({ where: { date } })).toMatchObject({
        visitors: 2,
        newVisitors: 1,
        returningVisitors: 1,
        sessions: 2,
        pageViews: 1,
      });
      expect(await db.sellerMetricsDaily.findUnique({ where: { date } })).toMatchObject({
        activeSellers: 1,
        advertsStarted: 1,
        advertsPublished: 1,
        advertsSold: 1,
      });
      expect(await db.aiMetricsDaily.findMany({ where: { date } })).toMatchObject([
        {
          feature: 'AI_CAR_FINDER',
          started: 1,
          completed: 1,
          avgLatencyMs: 120,
          inputTokens: 60,
        },
      ]);
    });
  },
);
