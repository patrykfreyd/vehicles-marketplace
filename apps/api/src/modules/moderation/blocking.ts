import { ForbiddenException } from '@nestjs/common';
import { db, type Prisma } from '@vehicles-marketplace/db';

export function blockPair(first: string, second: string) {
  return {
    OR: [
      { blockerId: first, blockedUserId: second },
      { blockerId: second, blockedUserId: first },
    ],
  };
}

export async function lockBlockPair(tx: Prisma.TransactionClient, first: string, second: string) {
  const key = JSON.stringify(['block', ...[first, second].sort()]);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

export async function requireUnblocked(
  first: string,
  second: string,
  tx: Prisma.TransactionClient = db,
) {
  if (await tx.blockedUser.findFirst({ where: blockPair(first, second), select: { id: true } }))
    throw new ForbiddenException(
      'Messaging is unavailable because one participant has blocked the other.',
    );
}

export function unblockedSeller(userId?: string): Prisma.ListingWhereInput {
  return userId ? { seller: { blockedBy: { none: { blockerId: userId } } } } : {};
}
