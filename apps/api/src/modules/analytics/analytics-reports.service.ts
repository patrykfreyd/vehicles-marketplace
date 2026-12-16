import { Inject, Injectable } from '@nestjs/common';
import {
  ANALYTICS_DAY_MS,
  Prisma,
  analyticsFacts,
  analyticsScope,
  type PrismaClient,
} from '@vehicles-marketplace/db';
import { searchFilterSummary } from '@vehicles-marketplace/utils';
import {
  normalizeAnalyticsSearch,
  type AnalyticsAttributionReport,
  type AnalyticsDemandReport,
  type AnalyticsReportQuery,
} from '@vehicles-marketplace/validation';
import { DB } from '../../common/db/db.module';
import { SearchService } from '../search/search.service';

type Criteria = NonNullable<ReturnType<typeof normalizeAnalyticsSearch>>;
type Campaign = AnalyticsAttributionReport['items'][number];
type JourneyEvent = {
  visitor: string;
  sessionId: string;
  listingId: string | null;
  eventName: string;
  campaign: string | null;
  source: string | null;
  medium: string | null;
  matches: boolean;
};
const journeyEvents = [
  'SESSION_STARTED',
  'PAGE_VIEW',
  'SEARCH_PERFORMED',
  'LISTING_VIEW',
  'WATCHLIST_ADD',
  'MESSAGE_STARTED',
  'VIEWING_REQUESTED',
];

function dateFrom(query: AnalyticsReportQuery, now: Date) {
  return new Date(now.getTime() - Number(query.days) * ANALYTICS_DAY_MS);
}

function funnel(events: JourneyEvent[]) {
  let searched = false;
  let viewed = false;
  let watchlisted = false;
  let enquired = false;
  let requestedViewing = false;
  const viewedListings = new Set<string>();
  const enquiredListings = new Set<string>();
  for (const event of events) {
    if (event.eventName === 'SEARCH_PERFORMED') searched = true;
    if (searched && event.eventName === 'LISTING_VIEW' && event.matches) {
      viewed = true;
      if (event.listingId) viewedListings.add(event.listingId);
    }
    if (
      !viewed ||
      !event.matches ||
      (event.listingId && viewedListings.size && !viewedListings.has(event.listingId))
    )
      continue;
    if (event.eventName === 'WATCHLIST_ADD') watchlisted = true;
    if (event.eventName === 'MESSAGE_STARTED') {
      enquired = true;
      if (event.listingId) enquiredListings.add(event.listingId);
    }
    if (
      enquired &&
      event.eventName === 'VIEWING_REQUESTED' &&
      (!event.listingId || !enquiredListings.size || enquiredListings.has(event.listingId))
    )
      requestedViewing = true;
  }
  return { searched, viewed, watchlisted, enquired, requestedViewing };
}

@Injectable()
export class AnalyticsReportsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    private readonly search: SearchService,
  ) {}

  async demandGap(query: AnalyticsReportQuery, now = new Date()): Promise<AnalyticsDemandReport> {
    const rows = await this.db.$queryRaw<
      { criteria: Prisma.JsonValue; searchCount: number }[]
    >(Prisma.sql`
      WITH misses AS (
        SELECT DISTINCT ON (COALESCE(search_id, id)) properties->'criteria' AS criteria
        FROM (${analyticsFacts(dateFrom(query, now), now, ['SEARCH_ZERO_RESULTS'])}) facts
        ${analyticsScope}
        WHERE jsonb_typeof(properties->'criteria') = 'object'
          AND COALESCE(properties->>'page', '1') = '1'
          AND dimension = ${query.dimension} AND value = ${query.value ?? ''}
        ORDER BY COALESCE(search_id, id), occurred_at, id
      )
      SELECT criteria, COUNT(*)::int AS "searchCount" FROM misses GROUP BY criteria
    `);
    const groups = new Map<string, { criteria: Criteria; searchCount: number }>();
    for (const row of rows) {
      const criteria = normalizeAnalyticsSearch(row.criteria);
      if (!criteria || !Object.keys(criteria).length) continue;
      const key = JSON.stringify(criteria);
      const group = groups.get(key);
      if (group) group.searchCount += row.searchCount;
      else groups.set(key, { criteria, searchCount: row.searchCount });
    }
    const ranked = [...groups.entries()]
      .filter(([, group]) => group.searchCount >= 2)
      .sort(([left, a], [right, b]) => b.searchCount - a.searchCount || left.localeCompare(right));
    const items: AnalyticsDemandReport['items'] = [];
    for (let i = 0; i < ranked.length && items.length < 25; i += 8) {
      const checked = await Promise.all(
        ranked
          .slice(i, i + 8)
          .map(async ([, group]) =>
            (await this.search.hasLiveInventory(group.criteria)) ? undefined : group,
          ),
      );
      for (const group of checked) {
        if (group)
          items.push({
            filters: searchFilterSummary(group.criteria),
            searchCount: group.searchCount,
            availableListings: 0,
          });
      }
    }
    return { items: items.slice(0, 25) };
  }

  async attribution(
    query: AnalyticsReportQuery,
    now = new Date(),
  ): Promise<AnalyticsAttributionReport> {
    const rows = await this.db.$queryRaw<JourneyEvent[]>(Prisma.sql`
      WITH journey AS MATERIALIZED (
        ${analyticsFacts(dateFrom(query, now), now, journeyEvents)}
      ), tagged_sessions AS (
        SELECT DISTINCT session_id FROM journey
        WHERE campaign IS NOT NULL AND properties->>'marketingConsent' IS DISTINCT FROM 'false'
      )
      SELECT j.visitor, j.session_id AS "sessionId", j.listing_id AS "listingId",
        j.event_name AS "eventName", j.campaign, j.source, j.medium,
        CASE ${query.dimension}
          WHEN 'make' THEN j.make_id = ${query.value ?? ''}
          WHEN 'model' THEN j.model_id = ${query.value ?? ''}
          WHEN 'generation' THEN j.generation_id = ${query.value ?? ''}
          WHEN 'region' THEN j.region = ${query.value ?? ''}
          WHEN 'platform' THEN j.platform = ${query.value ?? ''}
          WHEN 'device' THEN j.device_type = ${query.value ?? ''}
          ELSE TRUE END IS TRUE AS matches
      FROM journey j JOIN tagged_sessions USING (session_id)
      WHERE j.properties->>'marketingConsent' IS DISTINCT FROM 'false'
      ORDER BY j.session_id, j.occurred_at, j.id
    `);
    const sessions = new Map<string, JourneyEvent[]>();
    for (const event of rows) {
      const session = sessions.get(event.sessionId);
      if (session) session.push(event);
      else sessions.set(event.sessionId, [event]);
    }
    const campaigns = new Map<
      string,
      {
        touch: Pick<Campaign, 'campaign' | 'source' | 'medium'>;
        visitors: Map<string, ReturnType<typeof funnel>>;
      }
    >();
    for (const session of sessions.values()) {
      const start = session.findIndex(({ campaign }) => campaign);
      if (start < 0) continue;
      const entry = session[start]!;
      const campaign = entry.campaign!;
      const events = session
        .slice(start)
        .filter(
          (event) =>
            event.campaign === null ||
            (event.campaign === campaign &&
              event.source === entry.source &&
              event.medium === entry.medium),
        );
      if (!events.some(({ matches }) => matches)) continue;
      const key = JSON.stringify([campaign, entry.source, entry.medium]);
      let group = campaigns.get(key);
      if (!group) {
        group = {
          touch: { campaign, source: entry.source, medium: entry.medium },
          visitors: new Map(),
        };
        campaigns.set(key, group);
      }
      const stages = funnel(events);
      const previous = group.visitors.get(entry.visitor);
      if (previous) {
        for (const stage of Object.keys(stages) as (keyof typeof stages)[])
          previous[stage] ||= stages[stage];
      } else group.visitors.set(entry.visitor, stages);
    }
    const items = [...campaigns.values()].map(({ touch, visitors }) => {
      const report = {
        ...touch,
        visitors: visitors.size,
        searched: 0,
        viewed: 0,
        watchlisted: 0,
        enquired: 0,
        requestedViewing: 0,
      };
      for (const stages of visitors.values()) {
        for (const stage of Object.keys(stages) as (keyof typeof stages)[])
          report[stage] += Number(stages[stage]);
      }
      return report;
    });
    return {
      items: items
        .sort((a, b) => b.visitors - a.visitors || a.campaign.localeCompare(b.campaign))
        .slice(0, 100),
    };
  }
}
