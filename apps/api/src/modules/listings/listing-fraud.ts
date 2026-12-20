import {
  checkDuplicatePhotos,
  FRAUD_ACTIVE_STATUSES,
  recordFraudFlag,
  type Listing,
  type Prisma,
} from '@vehicles-marketplace/db';
import { normalizeRegistration } from '@vehicles-marketplace/validation';
import type { PricingService } from '../pricing/pricing.service';

const ACTIVE = { in: [...FRAUD_ACTIVE_STATUSES] };
const PRIVATE_LISTING_LIMIT = 5;
const LOW_PRICE_MEDIAN_FRACTION = 0.5;
const LOCATION_CHANGE_MILES = 100;

export async function checkListingPublication(
  tx: Prisma.TransactionClient,
  listing: Listing,
  pricing?: PricingService,
) {
  const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: listing.vehicleId } });
  const registration = normalizeRegistration(vehicle.registration);
  if (registration) {
    // All normal creation paths canonicalize registrations; normalize legacy
    // values as well so a space or letter case cannot evade the check.
    const matches = await tx.$queryRaw<
      { id: string; sellerId: string; registrationVerified: boolean }[]
    >`
      SELECT l.id, l.seller_id AS "sellerId", v.registration_verified AS "registrationVerified"
      FROM listings l JOIN vehicles v ON v.id = l.vehicle_id
      WHERE l.id <> ${listing.id}
        AND l.status IN ('LIVE', 'RESERVED')
        AND upper(regexp_replace(v.registration, '[[:space:]]+', '', 'g')) = ${registration}
    `;
    for (const match of matches) {
      await recordFraudFlag(
        tx,
        {
          entityType: 'LISTING',
          entityId: listing.id,
          flagType: 'DUPLICATE_REGISTRATION',
          details: {
            registration,
            registrationVerified: vehicle.registrationVerified,
            matchedListingId: match.id,
            matchedSellerId: match.sellerId,
            matchedRegistrationVerified: match.registrationVerified,
          },
        },
        [registration, ...[listing.id, match.id].sort()],
      );
    }
  }
  const photos = await tx.photoHash.findMany({
    where: { listingId: listing.id, media: { status: 'DONE' } },
  });
  for (const photo of photos) await checkDuplicatePhotos(tx, photo);
  await checkDealerVolume(tx, listing);
  if (pricing) await checkLowPrice(tx, listing, pricing);
}

async function checkDealerVolume(tx: Prisma.TransactionClient, listing: Listing) {
  const seller = await tx.user.findUniqueOrThrow({
    where: { id: listing.sellerId },
    select: { registrationIp: true, sellerProfile: { select: { type: true } } },
  });
  if (listing.dealerId || seller.sellerProfile?.type === 'DEALER') return;
  const activeCount = await tx.listing.count({
    where: { sellerId: listing.sellerId, dealerId: null, status: ACTIVE },
  });
  if (activeCount > PRIVATE_LISTING_LIMIT) {
    await recordFraudFlag(
      tx,
      {
        entityType: 'USER',
        entityId: listing.sellerId,
        flagType: 'DEALER_VOLUME_HEURISTIC',
        details: {
          reason: 'private_listing_volume',
          activeCount,
          threshold: PRIVATE_LISTING_LIMIT,
        },
      },
      [listing.sellerId, 'private_listing_volume'],
    );
  }

  const ips = [...new Set([seller.registrationIp, listing.createdFromIp])].filter(
    (ip): ip is string => Boolean(ip && ip !== '127.0.0.1' && ip !== '::1'),
  );
  for (const ip of ips) {
    const linked = await tx.listing.groupBy({
      by: ['sellerId'],
      where: {
        status: ACTIVE,
        dealerId: null,
        seller: { OR: [{ sellerProfile: { type: 'PRIVATE' } }, { sellerProfile: null }] },
        OR: [{ createdFromIp: ip }, { seller: { registrationIp: ip } }],
      },
      _count: { _all: true },
      orderBy: { sellerId: 'asc' },
    });
    const combinedCount = linked.reduce((total, row) => total + row._count._all, 0);
    if (linked.length < 2 || combinedCount <= PRIVATE_LISTING_LIMIT) continue;
    await recordFraudFlag(
      tx,
      {
        entityType: 'USER',
        entityId: listing.sellerId,
        flagType: 'DEALER_VOLUME_HEURISTIC',
        details: {
          reason: 'shared_creation_ip_listing_volume',
          threshold: PRIVATE_LISTING_LIMIT,
          combinedActiveCount: combinedCount,
          linkedSellers: linked.map((row) => ({
            sellerId: row.sellerId,
            activeCount: row._count._all,
          })),
        },
      },
      [listing.sellerId, 'shared_creation_ip_listing_volume', ...linked.map((row) => row.sellerId)],
    );
  }
}

export async function checkLowPrice(
  tx: Prisma.TransactionClient,
  listing: Listing,
  pricing: PricingService,
) {
  const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: listing.vehicleId } });
  const set = await pricing.comparablesFor(vehicle, tx);
  const { assessment, recommendedPricePence: median } = pricing.assessSet(set, listing.pricePence);
  if (
    median === null ||
    assessment.marketRangeLowPence === undefined ||
    listing.pricePence >= assessment.marketRangeLowPence ||
    listing.pricePence >= median * LOW_PRICE_MEDIAN_FRACTION
  )
    return;
  await recordFraudFlag(
    tx,
    {
      entityType: 'LISTING',
      entityId: listing.id,
      flagType: 'SUSPICIOUSLY_LOW_PRICE',
      details: {
        pricePence: listing.pricePence,
        medianPricePence: median,
        marketRangeLowPence: assessment.marketRangeLowPence,
        marketRangeHighPence: assessment.marketRangeHighPence ?? null,
        comparableCount: assessment.comparableCount,
        comparabilityTier: assessment.comparabilityTier ?? null,
        thresholdPence: median * LOW_PRICE_MEDIAN_FRACTION,
      },
    },
    [listing.id, listing.pricePence],
  );
}

export async function checkLocationChange(
  tx: Prisma.TransactionClient,
  previous: Listing,
  current: Listing,
) {
  if (
    (!previous.publishedAt && !['LIVE', 'RESERVED', 'PAUSED'].includes(previous.status)) ||
    previous.latitude === null ||
    previous.longitude === null ||
    current.latitude === null ||
    current.longitude === null
  )
    return;
  const radians = Math.PI / 180;
  const lat1 = previous.latitude * radians;
  const lat2 = current.latitude * radians;
  const a =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(((current.longitude - previous.longitude) * radians) / 2) ** 2;
  const distanceMiles = 2 * 3959 * Math.asin(Math.sqrt(Math.min(1, a)));
  if (distanceMiles <= LOCATION_CHANGE_MILES) return;
  await recordFraudFlag(
    tx,
    {
      entityType: 'LISTING',
      entityId: current.id,
      flagType: 'UNUSUAL_LOCATION_CHANGE',
      details: {
        previous: {
          latitude: previous.latitude,
          longitude: previous.longitude,
          postcodeArea: previous.locationPostcodeArea,
        },
        current: {
          latitude: current.latitude,
          longitude: current.longitude,
          postcodeArea: current.locationPostcodeArea,
        },
        distanceMiles: Math.round(distanceMiles),
        thresholdMiles: LOCATION_CHANGE_MILES,
      },
    },
    [current.id, previous.latitude, previous.longitude, current.latitude, current.longitude],
  );
}
