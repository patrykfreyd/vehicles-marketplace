import { createHash } from 'node:crypto';
import type { FraudFlagEntityType, FraudFlagType, PhotoHash, Prisma } from '@prisma/client';

export const FRAUD_ACTIVE_STATUSES = ['LIVE', 'RESERVED'] as const;
export const PHOTO_HASH_BITS = 128;
export const MAX_PHOTO_HASH_DISTANCE = 10;
const MAX_PHOTO_COLOUR_DISTANCE = 60;

// Publication and photo completion can happen in different processes. Take
// this transaction-scoped lock before either changes the matching population.
export async function lockFraudChecks(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(31, 1)`;
}

export async function recordFraudFlag(
  tx: Prisma.TransactionClient,
  flag: {
    entityType: FraudFlagEntityType;
    entityId: string;
    flagType: FraudFlagType;
    details: Prisma.InputJsonObject;
  },
  evidence: readonly (string | number)[],
) {
  // A stable evidence ID makes retries and repeat publication idempotent,
  // including after a moderator has reviewed the flag.
  const key = JSON.stringify([flag.flagType, ...evidence]);
  const id = `frd_${createHash('sha256').update(key).digest('hex')}`;
  await tx.fraudFlag.createMany({ data: { id, ...flag }, skipDuplicates: true });
}

export async function checkDuplicatePhotos(tx: Prisma.TransactionClient, photo: PhotoHash) {
  const matches = await tx.$queryRaw<
    {
      mediaId: string;
      listingId: string;
      sellerId: string;
      hash: string;
      distance: number;
      reverse: boolean;
    }[]
  >`
    SELECT p.media_id AS "mediaId", p.listing_id AS "listingId", p.seller_id AS "sellerId", p.hash,
           bit_count(('x' || left(p.hash, 32))::bit(128) # ('x' || left(${photo.hash}, 32))::bit(128))::int AS distance,
           (source_listing.status IN ('LIVE', 'RESERVED') AND
             (m.created_at, m.id) > (source.created_at, source.id)) AS reverse
    FROM photo_hashes p
    JOIN listings l ON l.id = p.listing_id
    JOIN media m ON m.id = p.media_id
    JOIN media source ON source.id = ${photo.mediaId}
    JOIN listings source_listing ON source_listing.id = source.listing_id
    WHERE p.seller_id <> ${photo.sellerId}
      AND l.status IN ('LIVE', 'RESERVED')
      AND source_listing.status IN ('DRAFT', 'LIVE', 'RESERVED', 'PAUSED')
      AND m.status = 'DONE'
      AND bit_count(('x' || left(p.hash, 32))::bit(128) # ('x' || left(${photo.hash}, 32))::bit(128)) <= ${MAX_PHOTO_HASH_DISTANCE}
  `;
  for (const match of matches) {
    const colour = Buffer.from(photo.hash.slice(32), 'hex');
    const matchedColour = Buffer.from(match.hash.slice(32), 'hex');
    const colourDistance = colour.reduce(
      (sum, value, index) => sum + Math.abs(value - matchedColour[index]!),
      0,
    );
    if (colourDistance > MAX_PHOTO_COLOUR_DISTANCE) continue;
    // If both are active, point the flag at the later upload even if a
    // legacy photo was hashed after it during backfill.
    const [subject, reference] = match.reverse ? [match, photo] : [photo, match];
    await recordFraudFlag(
      tx,
      {
        entityType: 'LISTING',
        entityId: subject.listingId,
        flagType: 'DUPLICATE_PHOTO_SUSPECTED',
        details: {
          mediaId: subject.mediaId,
          matchedMediaId: reference.mediaId,
          matchedListingId: reference.listingId,
          matchedSellerId: reference.sellerId,
          hammingDistance: match.distance,
          similarity: 1 - match.distance / PHOTO_HASH_BITS,
          maxHammingDistance: MAX_PHOTO_HASH_DISTANCE,
          colourDistance,
          maxColourDistance: MAX_PHOTO_COLOUR_DISTANCE,
        },
      },
      [photo.mediaId, match.mediaId].sort(),
    );
  }
}

export async function recordPhotoHash(tx: Prisma.TransactionClient, mediaId: string, hash: string) {
  const media = await tx.media.findUnique({
    where: { id: mediaId },
    select: { listingId: true, listing: { select: { sellerId: true } }, status: true },
  });
  if (media?.status !== 'DONE') return;
  const data = { mediaId, listingId: media.listingId, sellerId: media.listing.sellerId, hash };
  const photo = await tx.photoHash.upsert({
    where: { mediaId },
    create: { id: mediaId, ...data },
    update: { hash },
  });
  await checkDuplicatePhotos(tx, photo);
}
