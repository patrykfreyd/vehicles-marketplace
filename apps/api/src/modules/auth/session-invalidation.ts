import type { Prisma } from '@vehicles-marketplace/db';

// Keep session revocation in the same transaction as the account restriction.
export async function revokeUserSessions(tx: Prisma.TransactionClient, userId: string) {
  await tx.session.deleteMany({ where: { userId } });
}
