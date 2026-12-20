import { ForbiddenException } from '@nestjs/common';
import { db, type Prisma, type DealerStaffRole } from '@vehicles-marketplace/db';

export function dealerListingAccess(userId: string): Prisma.ListingWhereInput {
  return {
    OR: [{ dealerId: null, sellerId: userId }, { dealer: { staff: { some: { userId } } } }],
  };
}

export async function canAccessDealerListing(
  listing: { sellerId: string; dealerId?: string | null },
  userId: string,
  tx: Prisma.TransactionClient = db,
) {
  if (!listing.dealerId) return listing.sellerId === userId;
  return !!(await tx.dealerStaff.findUnique({
    where: { dealerId_userId: { dealerId: listing.dealerId, userId } },
  }));
}

export async function requireDealerRole(
  dealerId: string,
  userId: string,
  roles: DealerStaffRole[] = ['OWNER', 'MANAGER', 'STAFF'],
  tx: Prisma.TransactionClient = db,
) {
  const staff = await tx.dealerStaff.findUnique({
    where: { dealerId_userId: { dealerId, userId } },
  });
  if (!staff || !roles.includes(staff.role))
    throw new ForbiddenException('You do not have permission to manage this dealership.');
  return staff;
}

export async function lockDealer(tx: Prisma.TransactionClient, dealerId: string) {
  await tx.$queryRaw`SELECT id FROM dealers WHERE id = ${dealerId} FOR UPDATE`;
}

/** Resolve the currently authorized seller-side recipients for an advert. */
export async function listingSellerRecipients(
  listingId: string,
  originalSellerId: string,
  tx: Prisma.TransactionClient = db,
  buyerId?: string,
): Promise<string[]> {
  const listing = await tx.listing.findUnique({
    where: { id: listingId },
    select: { dealerId: true },
  });
  if (!listing) return [];
  if (!listing.dealerId) return [originalSellerId];
  const members = await tx.dealerStaff.findMany({
    where: {
      dealerId: listing.dealerId,
      user: {
        bannedAt: null,
        ...(buyerId
          ? {
              blocks: { none: { blockedUserId: buyerId } },
              blockedBy: { none: { blockerId: buyerId } },
            }
          : {}),
      },
    },
    orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    select: { userId: true },
  });
  return members.map((member) => member.userId);
}
