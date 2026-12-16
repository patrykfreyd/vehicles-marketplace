import {
  ANALYTICS_DAY_MS,
  Prisma,
  analyticsFacts,
  analyticsScope,
  analyticsUtcDay,
  type PrismaClient,
} from '@vehicles-marketplace/db';

function numericProperty(key: string) {
  return Prisma.sql`CASE WHEN jsonb_typeof(properties->${key}) = 'number'
    THEN GREATEST((properties->>${key})::double precision, 0) END`;
}

export async function aggregateAnalyticsDay(db: PrismaClient, day: Date) {
  const start = analyticsUtcDay(day);
  const end = new Date(start.getTime() + ANALYTICS_DAY_MS);
  const week = new Date(end.getTime() - 7 * ANALYTICS_DAY_MS);
  const month = new Date(end.getTime() - 30 * ANALYTICS_DAY_MS);
  await db.$transaction(
    async (tx) => {
      // Replacing the entire day removes obsolete groups when late events or
      // identity links change it. A failed or concurrent job can't expose a partial day.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(28, ${start.getTime() / ANALYTICS_DAY_MS}::int)`;
      await tx.marketplaceMetricsDaily.deleteMany({ where: { date: start } });
      await tx.searchMetricsDaily.deleteMany({ where: { date: start } });
      await tx.catalogueMetricsDaily.deleteMany({ where: { date: start } });
      await tx.trafficMetricsDaily.deleteMany({ where: { date: start } });
      await tx.sellerMetricsDaily.deleteMany({ where: { date: start } });
      await tx.aiMetricsDaily.deleteMany({ where: { date: start } });

      await tx.$executeRaw`
      WITH recent AS MATERIALIZED (
        SELECT facts.*, MIN(LEAST(first_seen_at, occurred_at)) OVER (PARTITION BY visitor) AS first_visit
        FROM (${analyticsFacts(month, end)}) facts
      ), today AS MATERIALIZED (
        SELECT * FROM recent WHERE occurred_at >= ${start}
      ), activity AS (
        SELECT dimension, value,
          COUNT(DISTINCT visitor) FILTER (WHERE occurred_at >= ${start}) AS dau,
          COUNT(DISTINCT visitor) FILTER (WHERE occurred_at >= ${week}) AS wau,
          COUNT(DISTINCT visitor) AS mau,
          COUNT(DISTINCT visitor) FILTER (WHERE occurred_at >= ${start} AND first_visit >= ${start}) AS new_visitors,
          COUNT(DISTINCT visitor) FILTER (WHERE occurred_at >= ${start} AND first_visit < ${start}) AS returning_visitors,
          COUNT(DISTINCT visitor) FILTER (WHERE occurred_at >= ${start} AND event_name = 'REGISTER') AS registrations,
          COUNT(*) FILTER (WHERE occurred_at >= ${start} AND event_name IN ('LISTING_IMPRESSION', 'CAR_IMPRESSION')) AS impressions,
          COUNT(*) FILTER (WHERE occurred_at >= ${start} AND event_name = 'LISTING_VIEW') AS views,
          COUNT(*) FILTER (WHERE occurred_at >= ${start} AND event_name = 'LIKE') AS likes,
          COUNT(*) FILTER (WHERE occurred_at >= ${start} AND event_name = 'WATCHLIST_ADD') AS watchlists,
          COUNT(DISTINCT COALESCE(properties->>'conversationId', id))
            FILTER (WHERE occurred_at >= ${start} AND event_name = 'MESSAGE_STARTED') AS enquiries,
          COUNT(DISTINCT COALESCE(properties->>'viewingRequestId', id))
            FILTER (WHERE occurred_at >= ${start} AND event_name = 'VIEWING_REQUESTED') AS viewings
        FROM recent ${analyticsScope}
        WHERE value IS NOT NULL GROUP BY dimension, value
      ), eligible_searches AS (
        SELECT today.*, ${numericProperty('total')} AS result_count,
          CASE
            WHEN properties->>'searchType' IN ('STANDARD', 'ADVANCED', 'AI_SEARCH', 'DISCOVER')
              THEN properties->>'searchType'
            WHEN properties->>'mode' IN ('search', 'finder', 'ai') THEN 'AI_SEARCH'
            WHEN properties->>'mode' = 'advanced' THEN 'ADVANCED'
            WHEN event_name = 'DISCOVER_SESSION_STARTED' THEN 'DISCOVER'
            ELSE 'STANDARD'
          END AS search_type,
          CASE WHEN event_name = 'DISCOVER_SESSION_STARTED'
            THEN COALESCE(properties->>'discoverSessionId', id)
            ELSE COALESCE(search_id, id)
          END AS search_key
        FROM today
        WHERE event_name IN ('SEARCH_PERFORMED', 'SEARCH_ZERO_RESULTS', 'DISCOVER_SESSION_STARTED')
          AND COALESCE(properties->>'page', '1') = '1'
      ), discover_counts AS (
        SELECT properties->>'discoverSessionId' AS discover_session, visitor,
          COUNT(DISTINCT listing_id)::double precision AS results
        FROM today
        WHERE event_name = 'CAR_IMPRESSION' AND properties->>'discoverSessionId' IS NOT NULL
        GROUP BY properties->>'discoverSessionId', visitor
      ), searches AS (
        SELECT DISTINCT ON (search_key) eligible_searches.*,
          CASE WHEN search_type = 'DISCOVER' AND event_name = 'DISCOVER_SESSION_STARTED'
            THEN COALESCE(discover_counts.results, 0)
          WHEN BOOL_OR(event_name = 'SEARCH_ZERO_RESULTS') OVER (PARTITION BY search_key) THEN 0
          ELSE result_count END AS results
        FROM eligible_searches
        LEFT JOIN discover_counts ON discover_counts.discover_session = eligible_searches.search_key
          AND discover_counts.visitor = eligible_searches.visitor
        ORDER BY search_key, (event_name = 'SEARCH_ZERO_RESULTS'), occurred_at, id
      ), search_counts AS (
        SELECT dimension, value, search_type, COUNT(*) AS total,
          COUNT(*) FILTER (WHERE results = 0) AS zeros, AVG(results) AS average,
          COUNT(results) AS samples
        FROM searches ${analyticsScope}
        WHERE value IS NOT NULL GROUP BY dimension, value, search_type
      ), search_totals AS (
        SELECT dimension, value, SUM(total) AS total, SUM(zeros) AS zeros, SUM(samples) AS samples
        FROM search_counts WHERE search_type <> 'DISCOVER'
        GROUP BY dimension, value
      ), inventory AS (
        SELECT l.id, l.seller_id, l.published_at, l.sold_at,
          l.status = 'LIVE' AND d.status = 'APPROVED'
            AND (l.published_at IS NULL OR l.published_at < ${end}) AS live,
          l.published_at >= ${start} AND l.published_at < ${end} AS published,
          l.sold_at >= ${start} AND l.sold_at < ${end} AS sold,
          m.make_id, g.model_id, d.generation_id, l.location_postcode_area AS region,
          NULL::text AS platform, NULL::text AS device_type
        FROM listings l JOIN vehicles v ON v.id = l.vehicle_id
        LEFT JOIN derivatives d ON d.id = v.derivative_id
        LEFT JOIN generations g ON g.id = d.generation_id
        LEFT JOIN models m ON m.id = g.model_id
        WHERE l.status = 'LIVE'
          OR (l.published_at >= ${start} AND l.published_at < ${end})
          OR (l.sold_at >= ${start} AND l.sold_at < ${end})
      ), stock AS (
        SELECT dimension, value, COUNT(*) FILTER (WHERE live) AS live,
          COUNT(*) FILTER (WHERE published) AS published, COUNT(*) FILTER (WHERE sold) AS sold,
          SUM(EXTRACT(EPOCH FROM sold_at - published_at) / 86400)
            FILTER (WHERE sold AND sold_at >= published_at) AS sale_days,
          COUNT(*) FILTER (WHERE sold AND sold_at >= published_at) AS sale_samples
        FROM inventory ${analyticsScope} WHERE value IS NOT NULL GROUP BY dimension, value
      ), listing_events AS (
        SELECT DISTINCT ON (event_name, COALESCE(listing_id, id)) today.*
        FROM today
        WHERE event_name IN ('ADVERT_PUBLISHED', 'ADVERT_MARKED_SOLD')
        ORDER BY event_name, COALESCE(listing_id, id), occurred_at, id
      ), publication_times AS (
        SELECT subject.listing_id, COALESCE(subject.published_at, (
          SELECT MIN(published.occurred_at) FROM analytics_events published
          WHERE published.listing_id = subject.listing_id AND published.event_name = 'ADVERT_PUBLISHED'
        )) AS first_published
        FROM (
          SELECT DISTINCT listing_id, published_at FROM today
          WHERE listing_id IS NOT NULL AND event_name IN ('MESSAGE_STARTED', 'ADVERT_MARKED_SOLD')
        ) subject
      ), lifecycle AS (
        SELECT dimension, value,
          COUNT(*) FILTER (WHERE event_name = 'ADVERT_PUBLISHED' AND
            (dimension IN ('platform', 'device') OR published_at IS NULL)) AS published,
          COUNT(*) FILTER (WHERE event_name = 'ADVERT_MARKED_SOLD' AND
            (dimension IN ('platform', 'device') OR sold_at IS NULL)) AS sold,
          SUM(EXTRACT(EPOCH FROM COALESCE(sold_at, occurred_at) - first_published) / 86400)
            FILTER (WHERE event_name = 'ADVERT_MARKED_SOLD'
              AND (dimension IN ('platform', 'device') OR sold_at IS NULL)
              AND COALESCE(sold_at, occurred_at) >= first_published) AS sale_days,
          COUNT(*) FILTER (WHERE event_name = 'ADVERT_MARKED_SOLD'
              AND (dimension IN ('platform', 'device') OR sold_at IS NULL)
              AND COALESCE(sold_at, occurred_at) >= first_published) AS sale_samples
        FROM listing_events LEFT JOIN publication_times USING (listing_id)
        ${analyticsScope} WHERE value IS NOT NULL GROUP BY dimension, value
      ), first_enquiries AS (
        SELECT DISTINCT ON (listing_id) today.*, first_published
        FROM today JOIN publication_times USING (listing_id)
        WHERE event_name = 'MESSAGE_STARTED' AND occurred_at >= first_published
        ORDER BY listing_id, occurred_at, id
      ), enquiry_time AS (
        SELECT dimension, value, AVG(EXTRACT(EPOCH FROM occurred_at - first_published) / 3600) AS hours
        FROM first_enquiries ${analyticsScope}
        WHERE value IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM analytics_events earlier
          WHERE earlier.listing_id = first_enquiries.listing_id
            AND earlier.event_name = 'MESSAGE_STARTED'
            AND earlier.occurred_at >= first_enquiries.first_published
            AND earlier.occurred_at < ${start}
        )
        GROUP BY dimension, value
      ), keys AS (
        SELECT dimension, value FROM activity
        UNION SELECT dimension, value FROM stock
        UNION SELECT 'all', ''
      ), marketplace AS (
        INSERT INTO marketplace_metrics_daily (
          id, date, dimension, value, daily_active_users, weekly_active_users, monthly_active_users,
          new_visitors, returning_visitors, registrations, searches_performed, search_zero_result_rate,
          live_listings, new_listings, listings_sold, total_impressions, total_views, total_likes,
          total_watchlists, total_enquiries, total_viewing_requests, avg_days_to_sale, avg_hours_to_first_enquiry
        )
        SELECT gen_random_uuid()::text, ${start}::date, dimension, value,
          COALESCE(dau, 0), COALESCE(wau, 0), COALESCE(mau, 0),
          COALESCE(new_visitors, 0), COALESCE(returning_visitors, 0), COALESCE(registrations, 0),
          COALESCE(search_totals.total, 0), COALESCE(search_totals.zeros / NULLIF(search_totals.samples, 0), 0),
          CASE WHEN dimension NOT IN ('platform', 'device') THEN COALESCE(stock.live, 0) END,
          COALESCE(stock.published, 0) + COALESCE(lifecycle.published, 0),
          COALESCE(stock.sold, 0) + COALESCE(lifecycle.sold, 0),
          COALESCE(impressions, 0), COALESCE(views, 0), COALESCE(likes, 0),
          COALESCE(watchlists, 0), COALESCE(enquiries, 0), COALESCE(viewings, 0),
          (COALESCE(stock.sale_days, 0) + COALESCE(lifecycle.sale_days, 0))
            / NULLIF(COALESCE(stock.sale_samples, 0) + COALESCE(lifecycle.sale_samples, 0), 0),
          enquiry_time.hours
        FROM keys LEFT JOIN activity USING (dimension, value)
        LEFT JOIN search_totals USING (dimension, value)
        LEFT JOIN stock USING (dimension, value)
        LEFT JOIN lifecycle USING (dimension, value)
        LEFT JOIN enquiry_time USING (dimension, value)
        RETURNING dimension, daily_active_users, new_visitors, returning_visitors, new_listings, listings_sold
      ), search_metrics AS (
        INSERT INTO search_metrics_daily (
          id, date, dimension, value, search_type, search_count, zero_result_count, avg_result_count, result_samples
        )
        SELECT gen_random_uuid()::text, ${start}::date, dimension, value, search_type, total, zeros, average, samples
        FROM search_counts
      ), catalogue AS (
        INSERT INTO catalogue_metrics_daily (
          id, date, dimension, value, hierarchy_key, make_id, model_id, generation_id, page_views, search_appearances
        )
        SELECT gen_random_uuid()::text, ${start}::date, dimension, value,
          array_to_json(ARRAY[make_id, model_id, generation_id])::text,
          make_id, model_id, generation_id,
          COUNT(*) FILTER (WHERE event_name = 'PAGE_VIEW'),
          COUNT(*) FILTER (WHERE event_name = 'LISTING_IMPRESSION')
        FROM today ${analyticsScope}
        WHERE value IS NOT NULL AND (make_id IS NOT NULL OR model_id IS NOT NULL OR generation_id IS NOT NULL)
          AND ((event_name = 'PAGE_VIEW' AND properties->>'pageType' IN ('MAKE', 'MODEL', 'GENERATION', 'DERIVATIVE'))
            OR (event_name = 'LISTING_IMPRESSION' AND (search_id IS NOT NULL OR properties->>'surface' = 'search')))
        GROUP BY dimension, value, make_id, model_id, generation_id
      ), traffic AS (
        INSERT INTO traffic_metrics_daily (id, date, visitors, new_visitors, returning_visitors, sessions, page_views)
        SELECT gen_random_uuid()::text, ${start}::date, daily_active_users, new_visitors, returning_visitors,
          (SELECT COUNT(DISTINCT session_id) FROM today),
          (SELECT COUNT(*) FROM today WHERE event_name = 'PAGE_VIEW')
        FROM marketplace WHERE dimension = 'all'
      ), seller AS (
        INSERT INTO seller_metrics_daily (
          id, date, active_sellers, adverts_started, vehicles_confirmed, adverts_abandoned, adverts_published, adverts_sold
        )
        SELECT gen_random_uuid()::text, ${start}::date,
          (SELECT COUNT(DISTINCT actor) FROM (
            SELECT visitor AS actor FROM today
            WHERE event_name IN ('SELL_STARTED', 'REGISTRATION_LOOKUP', 'VEHICLE_CONFIRMED', 'ADVERT_STEP_STARTED',
              'ADVERT_STEP_COMPLETED', 'ADVERT_PUBLISHED', 'ADVERT_MARKED_SOLD', 'PRICE_CHANGED')
            UNION SELECT seller_id FROM inventory WHERE published OR sold
          ) active),
          (SELECT COUNT(*) FROM today WHERE event_name = 'SELL_STARTED'),
          (SELECT COUNT(*) FROM today WHERE event_name = 'VEHICLE_CONFIRMED'),
          (SELECT COUNT(*) FROM today WHERE event_name = 'ADVERT_ABANDONED'),
          new_listings, listings_sold
        FROM marketplace WHERE dimension = 'all'
      ), ai_activity AS (
        SELECT today.*,
          CASE WHEN event_name LIKE 'AI_ADVERT_%' THEN 'AI_ADVERT'
            WHEN properties->>'mode' = 'finder' THEN 'AI_CAR_FINDER'
            ELSE 'AI_SEARCH' END AS feature
        FROM today WHERE event_name LIKE 'AI_SEARCH_%' OR event_name LIKE 'AI_ADVERT_%'
      )
      INSERT INTO ai_metrics_daily (
        id, date, feature, started, completed, failed, accepted, avg_latency_ms, input_tokens, output_tokens, estimated_cost_usd
      )
      SELECT gen_random_uuid()::text, ${start}::date, feature,
        COUNT(*) FILTER (WHERE event_name = 'AI_SEARCH_STARTED'),
        COUNT(*) FILTER (WHERE event_name IN ('AI_SEARCH_COMPLETED', 'AI_ADVERT_GENERATED', 'AI_ADVERT_REGENERATED')),
        COUNT(*) FILTER (WHERE event_name = 'AI_SEARCH_FAILED'),
        COUNT(*) FILTER (WHERE event_name = 'AI_ADVERT_ACCEPTED'),
        AVG(${numericProperty('latencyMs')}) FILTER (WHERE event_name = 'AI_SEARCH_COMPLETED'),
        COALESCE(SUM(${numericProperty('inputTokens')}), 0),
        COALESCE(SUM(${numericProperty('outputTokens')}), 0),
        COALESCE(SUM(${numericProperty('estimatedCostUsd')}), 0)
      FROM ai_activity GROUP BY feature
    `;
    },
    { timeout: 120_000 },
  );
}
