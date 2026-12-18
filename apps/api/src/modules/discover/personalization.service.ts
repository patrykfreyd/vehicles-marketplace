import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  ANALYTICS_DAY_MS,
  db,
  listingInterests,
  PERSONALIZATION_MIN_INTERACTIONS,
  PERSONALIZATION_VERSION,
  personalizationListingSelect,
  scoreInterests,
  type PersonalizationListing,
} from '@vehicles-marketplace/db';
import type { DiscoverRequest } from '@vehicles-marketplace/validation';
import { z } from 'zod';
import { unblockedSeller } from '../moderation/blocking';
import { diversify } from './ranking';

const CANDIDATE_LIMIT = 500;
const COLD_VERSION = 'recency-diversity-v1';
const weightMap = z.record(z.string(), z.number().min(0).max(1));
const weightSchema = z.object({
  interactions: z.number().int().min(PERSONALIZATION_MIN_INTERACTIONS),
  makes: weightMap,
  models: weightMap,
  generations: weightMap,
  derivatives: weightMap,
  attributes: weightMap,
});
type Profile = { userId: string; weights: z.infer<typeof weightSchema> };
type Origin = Pick<DiscoverRequest, 'originLatitude' | 'originLongitude'>;

export const discoverVisibility = {
  status: { in: ['LIVE', 'RESERVED'] as ('LIVE' | 'RESERVED')[] },
  vehicle: { derivative: { status: 'APPROVED' as const } },
};

function distanceFromOrigin(listing: PersonalizationListing, origin?: Origin) {
  if (
    origin?.originLatitude == null ||
    origin.originLongitude == null ||
    listing.latitude == null ||
    listing.longitude == null
  )
    return;
  const radians = Math.PI / 180;
  const a = origin.originLatitude * radians;
  const b = listing.latitude * radians;
  const delta = (listing.longitude - origin.originLongitude) * radians;
  const cosine = Math.cos(a) * Math.cos(b) * Math.cos(delta) + Math.sin(a) * Math.sin(b);
  return 3958.7613 * Math.acos(Math.max(-1, Math.min(1, cosine)));
}

@Injectable()
export class PersonalizationService {
  private async profile(userId: string): Promise<Profile | undefined> {
    const row = await db.userInterestProfile.findUnique({ where: { userId } });
    if (
      row?.algorithmVersion !== PERSONALIZATION_VERSION ||
      row.computedAt.getTime() < Date.now() - 30 * ANALYTICS_DAY_MS
    )
      return;
    const weights = weightSchema.safeParse(row.weights);
    if (weights.success) return { userId, weights: weights.data };
  }

  async scoreListing(
    userId: string,
    listing: PersonalizationListing,
    origin?: Origin,
    loaded?: Profile,
  ) {
    const profile = loaded?.userId === userId ? loaded : await this.profile(userId);
    return profile
      ? scoreInterests(
          profile.weights,
          listingInterests(listing, distanceFromOrigin(listing, origin)),
        )
      : 0;
  }

  async rank(userId?: string, origin?: Origin) {
    const [recent, profile] = await Promise.all([
      db.listing.findMany({
        where: { ...discoverVisibility, ...unblockedSeller(userId) },
        orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
        take: CANDIDATE_LIMIT,
        select: { id: true, vehicle: { select: { derivativeId: true } } },
      }),
      userId ? this.profile(userId) : undefined,
    ]);
    const candidates = diversify(
      recent.map(({ id, vehicle }) => ({ id, derivativeId: vehicle.derivativeId! })),
    );
    const fallback = { ids: candidates.map(({ id }) => id), algorithmVersion: COLD_VERSION };
    if (!profile || !candidates.length) return fallback;

    const rows = await db.listing.findMany({
      where: { ...discoverVisibility, ...unblockedSeller(userId), id: { in: fallback.ids } },
      select: personalizationListingSelect,
    });
    const listings = new Map(rows.map((row) => [row.id, row]));
    const ranked = (
      await Promise.all(
        candidates.map(async (candidate) => {
          const listing = listings.get(candidate.id);
          return {
            ...candidate,
            score: listing ? await this.scoreListing(profile.userId, listing, origin, profile) : 0,
            modelId: listing?.vehicle.derivative?.generation.modelId,
          };
        }),
      )
    ).sort((a, b) => b.score - a.score);
    if (!ranked[0]?.score) return fallback;

    const topScore = ranked[0].score;
    // Randomize exploration per buyer and day so both surfaces agree on an
    // identical pool and refreshing still creates fresh placement IDs.
    const day = Math.floor(Date.now() / ANALYTICS_DAY_MS);
    const outside = ranked
      .filter(
        ({ score, modelId }) =>
          score < topScore * 0.6 && (!modelId || (profile.weights.models[modelId] ?? 0) < 0.5),
      )
      .map(({ id }) => ({
        id,
        order: createHash('sha256')
          .update(`${day}:${profile.userId}:${id}`)
          .digest()
          .readUInt32BE(),
      }))
      .sort((a, b) => a.order - b.order);
    const exploration = new Map(outside.map(({ id }, i) => [id, i]));
    const relevance = new Map(ranked.map(({ id }, i) => [id, i]));
    const rankedWithExploration = diversify(ranked, ({ id }, position) =>
      position % 5 === 0
        ? (exploration.get(id) ?? ranked.length + relevance.get(id)!)
        : relevance.get(id)!,
    );
    return {
      ids: rankedWithExploration.map(({ id }) => id),
      algorithmVersion: PERSONALIZATION_VERSION,
    };
  }
}
