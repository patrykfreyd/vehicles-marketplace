import {
  ANALYTICS_DAY_MS,
  listingInterests,
  PERSONALIZATION_LOOKBACK_DAYS,
  PERSONALIZATION_VERSION,
  personalizationListingSelect,
  type InterestWeights,
  type PersonalizationListing,
  type Prisma,
  type PrismaClient,
} from '@vehicles-marketplace/db';

const intentPoints = {
  LISTING_VIEW: 1,
  LISTING_DWELL: 2,
  PHOTO_INTERIOR_VIEW: 1,
  SPECIFICATIONS_VIEWED: 1,
  COMPARE_ADD: 3,
  COMPARE_VIEW: 3,
  LIKE: 2,
  WATCHLIST_ADD: 5,
  MESSAGE_STARTED: 10,
  VIEWING_REQUESTED: 20,
} as const;
const distanceEvents = ['SEARCH_RESULT_CLICKED', 'DETAIL_OPENED'];
const eventNames = [...Object.keys(intentPoints), ...distanceEvents];
const eventSelect = {
  eventName: true,
  occurredAt: true,
  sessionId: true,
  listingId: true,
  properties: true,
} satisfies Prisma.AnalyticsEventSelect;
type Event = Prisma.AnalyticsEventGetPayload<{ select: typeof eventSelect }>;

function eventListings(event: Event) {
  if (event.listingId) return [event.listingId];
  const ids = properties(event.properties)?.listingIds;
  return event.eventName === 'COMPARE_VIEW' && Array.isArray(ids)
    ? ids.slice(0, 5).filter((id): id is string => typeof id === 'string' && id.length <= 160)
    : [];
}

function properties(value: Prisma.JsonValue | null) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

export function deriveProfile(events: Event[], listings: PersonalizationListing[], asOf: Date) {
  const byId = new Map(listings.map((listing) => [listing.id, listing]));
  const distances = new Map<string, number>();
  for (const event of events) {
    const distance = properties(event.properties)?.distanceMiles;
    if (event.listingId && typeof distance === 'number' && distance >= 0 && distance <= 13_000)
      distances.set(event.listingId, distance);
  }

  const scores = new Map<string, number>();
  const totals = new Map<string, number>();
  const seen = new Set<string>();
  const viewed = new Set<string>();
  let interactions = 0;
  for (const event of events) {
    const name = event.eventName as keyof typeof intentPoints;
    if (!Object.hasOwn(intentPoints, name)) continue;
    if (name === 'LISTING_DWELL') {
      const duration = properties(event.properties)?.durationMs;
      if (typeof duration !== 'number' || duration <= 60_000) continue;
    }
    // Selecting a comparison and opening it are two taps on the same intent.
    const signal = name === 'COMPARE_VIEW' ? 'COMPARE_ADD' : name;
    for (const id of eventListings(event)) {
      const listing = byId.get(id);
      if (!listing) continue;
      const key = JSON.stringify([event.sessionId, id, signal]);
      if (seen.has(key)) continue;
      seen.add(key);
      let points: number = intentPoints[name];
      if (name === 'LISTING_VIEW') {
        if (viewed.has(id)) points += 4;
        viewed.add(id);
      }
      scores.set(id, (scores.get(id) ?? 0) + points);
      interactions++;
      const age = Math.max(0, asOf.getTime() - event.occurredAt.getTime());
      const decay = 2 ** (-age / (30 * ANALYTICS_DAY_MS));
      totals.set(id, (totals.get(id) ?? 0) + points * decay);
    }
  }

  const groups = {
    makes: new Map<string, number>(),
    models: new Map<string, number>(),
    generations: new Map<string, number>(),
    derivatives: new Map<string, number>(),
    attributes: new Map<string, number>(),
  };
  for (const [id, total] of totals) {
    const interests = listingInterests(byId.get(id)!, distances.get(id));
    const add = (group: Map<string, number>, key?: string) => {
      if (key) group.set(key, (group.get(key) ?? 0) + total);
    };
    add(groups.makes, interests.make);
    add(groups.models, interests.model);
    add(groups.generations, interests.generation);
    add(groups.derivatives, interests.derivative);
    interests.attributes.forEach((key) => add(groups.attributes, key));
  }
  function normalize(group: Map<string, number>) {
    let max = 0;
    for (const weight of group.values()) max = Math.max(max, weight);
    return Object.fromEntries([...group].map(([key, raw]) => [key, raw / max]));
  }
  const weights: InterestWeights = {
    interactions,
    makes: normalize(groups.makes),
    models: normalize(groups.models),
    generations: normalize(groups.generations),
    derivatives: normalize(groups.derivatives),
    attributes: normalize(groups.attributes),
  };
  return { weights, scores };
}

const USER_BATCH_SIZE = 100;
const MAX_EVENTS_PER_USER = 5000;

export async function computeProfiles(db: PrismaClient, asOf: Date) {
  const activeSince = new Date(asOf.getTime() - 30 * ANALYTICS_DAY_MS);
  const historySince = new Date(asOf.getTime() - PERSONALIZATION_LOOKBACK_DAYS * ANALYTICS_DAY_MS);
  let after = '';
  for (;;) {
    const users = await db.$queryRaw<{ id: string }[]>`
      SELECT u.id FROM users u
      WHERE u.id > ${after} AND EXISTS (
        SELECT 1 FROM analytics_events e
        WHERE e.user_id = u.id AND e.occurred_at >= ${activeSince} AND e.occurred_at < ${asOf}
      )
      ORDER BY u.id LIMIT ${USER_BATCH_SIZE}
    `;
    if (!users.length) return;
    for (const { id: userId } of users) {
      const events = await db.analyticsEvent.findMany({
        where: {
          userId,
          occurredAt: { gte: historySince, lt: asOf },
          eventName: { in: eventNames },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: MAX_EVENTS_PER_USER,
        select: eventSelect,
      });
      const ids = [...new Set(events.flatMap(eventListings))];
      await db.$transaction(async (tx) => {
        // Serialize the replacement per user and keep delayed retries from winning over a newer run.
        const [user] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE id = ${userId} FOR UPDATE
        `;
        if (!user) return;
        const existing = await tx.userInterestProfile.findUnique({
          where: { userId },
          select: { computedAt: true },
        });
        if (existing && existing.computedAt >= asOf) return;
        const listings = await tx.listing.findMany({
          where: { id: { in: ids }, sellerId: { not: userId } },
          select: personalizationListingSelect,
        });
        const { weights, scores } = deriveProfile(events.reverse(), listings, asOf);
        const data = { weights, computedAt: asOf, algorithmVersion: PERSONALIZATION_VERSION };
        await tx.userInterestProfile.upsert({
          where: { userId },
          create: { id: userId, userId, ...data },
          update: data,
        });
        await tx.buyerIntentScore.deleteMany({ where: { userId } });
        await tx.buyerIntentScore.createMany({
          data: [...scores].map(([listingId, score]) => ({
            id: `${userId}:${listingId}`,
            userId,
            listingId,
            score,
            computedAt: asOf,
          })),
        });
      });
    }
    after = users.at(-1)!.id;
  }
}
