import { Prisma } from '@prisma/client';

export const ANALYTICS_DAY_MS = 86_400_000;

export function analyticsUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// Read-time stitching preserves the append-only event log. An anonymous ID
// shared by multiple accounts stays anonymous until the event has a user ID.
export function analyticsFacts(from: Date, to: Date, eventNames?: string[]) {
  return Prisma.sql`
    SELECT e.id, e.event_name, e.occurred_at, e.session_id, e.listing_id, e.search_id,
      e.source, e.medium, e.campaign, e.platform, e.device_type, e.properties,
      COALESCE(e.user_id, linked.user_id, e.anonymous_id, e.session_id) AS visitor,
      COALESCE(acq.first_seen_at, anon.first_seen_at, e.occurred_at) AS first_seen_at,
      COALESCE(e.make_id, m.make_id) AS make_id,
      COALESCE(e.model_id, g.model_id) AS model_id,
      COALESCE(e.generation_id, d.generation_id) AS generation_id,
      l.location_postcode_area AS region, l.published_at, l.sold_at
    FROM analytics_events e
    LEFT JOIN LATERAL (
      SELECT MIN(user_id) user_id FROM anonymous_identity_links
      WHERE anonymous_id = e.anonymous_id HAVING COUNT(*) = 1
    ) linked ON e.user_id IS NULL
    LEFT JOIN user_acquisitions acq ON acq.user_id = COALESCE(e.user_id, linked.user_id)
    LEFT JOIN user_acquisitions anon ON anon.anonymous_id = e.anonymous_id
    LEFT JOIN listings l ON l.id = e.listing_id
    LEFT JOIN vehicles v ON v.id = COALESCE(e.vehicle_id, l.vehicle_id)
    LEFT JOIN derivatives d ON d.id = COALESCE(e.derivative_id, v.derivative_id)
    LEFT JOIN generations g ON g.id = COALESCE(e.generation_id, d.generation_id)
    LEFT JOIN models m ON m.id = COALESCE(e.model_id, g.model_id)
    WHERE e.occurred_at >= ${from} AND e.occurred_at < ${to}
    ${eventNames ? Prisma.sql`AND e.event_name = ANY(${eventNames})` : Prisma.empty}
  `;
}

export const analyticsScope = Prisma.sql`
  CROSS JOIN LATERAL (VALUES
    ('all', ''), ('make', make_id), ('model', model_id),
    ('generation', generation_id), ('region', region),
    ('platform', platform), ('device', device_type)
  ) AS scope(dimension, value)
`;
