import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@vehicles-marketplace/db';

export const DAY_MS = 86_400_000;

export async function lockListing(tx: Prisma.TransactionClient, listingId: string) {
  await tx.$queryRaw`SELECT id FROM listings WHERE id = ${listingId} FOR UPDATE`;
}

/** Caller holds the listing lock; each paid period is tracked independently. */
export async function refreshPromotionEffects(tx: Prisma.TransactionClient, listingId: string) {
  const effects = await tx.purchase.groupBy({
    by: ['packageType'],
    where: { listingId, status: 'COMPLETED', effectUntil: { gt: new Date() } },
    _max: { effectUntil: true },
  });
  const until = (type: string) =>
    effects.find((effect) => effect.packageType === type)?._max.effectUntil ?? null;
  await tx.listing.update({
    where: { id: listingId },
    data: {
      featuredUntil: until('FEATURED_LISTING'),
      boostedUntil: until('BOOST'),
      premiumUntil: until('PREMIUM'),
    },
  });
}

export async function requireDealerCapacity(tx: Prisma.TransactionClient, dealerId: string) {
  const subscription = await tx.dealerSubscription.findUnique({
    where: { dealerId },
    include: { plan: true },
  });
  if (
    !subscription ||
    !['active', 'trialing'].includes(subscription.status) ||
    !subscription.currentPeriodEnd ||
    subscription.currentPeriodEnd <= new Date()
  ) {
    // Existing dealers can retain their existing stock while setting up billing.
    throw new ConflictException('An active dealer subscription is required to publish stock.');
  }
  if (subscription.plan.listingLimit !== null) {
    const stock = await tx.listing.count({
      where: { dealerId, status: { in: ['LIVE', 'RESERVED'] } },
    });
    if (stock >= subscription.plan.listingLimit)
      throw new ConflictException('Your dealer plan has reached its live stock limit.');
  }
}
