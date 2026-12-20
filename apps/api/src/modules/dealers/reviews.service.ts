import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { db, type Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import type { ReviewInputSchema } from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { lockDealer, requireDealerRole } from './dealer-access';

const visible = { hiddenAt: null, deletedAt: null };

@Injectable()
export class ReviewsService {
  async list(dealerId: string, userId: string | undefined, page: number) {
    const where = { dealerId, ...visible };
    const include = {
      reviewer: { select: { displayName: true } },
      _count: { select: { helpfulVotes: true } },
      helpfulVotes: { where: { userId: userId || '' }, select: { userId: true } },
    } satisfies Prisma.ReviewInclude;
    const [total, rows] = await Promise.all([
      db.review.count({ where }),
      db.review.findMany({
        where,
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * 20,
        take: 20,
      }),
    ]);
    return {
      total,
      page,
      items: rows.map((row) => ({
        id: row.id,
        reviewerId: row.reviewerId,
        reviewerName: row.reviewer.displayName || 'Marketplace user',
        rating: row.rating,
        title: row.title,
        comment: row.comment,
        reply: row.reply,
        repliedAt: row.repliedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        helpfulCount: row._count.helpfulVotes,
        helpful: row.helpfulVotes.length > 0,
        mine: row.reviewerId === userId,
      })),
    };
  }

  async save(dealerId: string, userId: string, input: z.infer<typeof ReviewInputSchema>) {
    return db.$transaction(async (tx) => {
      await lockDealer(tx, dealerId);
      if (!(await tx.dealer.findUnique({ where: { id: dealerId } })))
        throw new NotFoundException('Dealer not found.');
      if (await tx.dealerStaff.findUnique({ where: { dealerId_userId: { dealerId, userId } } }))
        throw new ForbiddenException('You cannot review your own dealership.');
      const existing = await tx.review.findUnique({
        where: { dealerId_reviewerId: { dealerId, reviewerId: userId } },
      });
      if (existing?.hiddenAt) throw new ConflictException('This review is hidden by moderation.');
      const row = await tx.review.upsert({
        where: { dealerId_reviewerId: { dealerId, reviewerId: userId } },
        create: { id: createId('rev'), dealerId, reviewerId: userId, ...input },
        update: {
          rating: input.rating,
          title: input.title ?? null,
          comment: input.comment ?? null,
          deletedAt: null,
          reply: null,
          repliedAt: null,
        },
      });
      return { id: row.id };
    });
  }

  async remove(dealerId: string, userId: string, id: string) {
    const updated = await db.review.updateMany({
      where: { id, dealerId, reviewerId: userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (!updated.count) throw new NotFoundException('Review not found.');
    return { id };
  }

  async reply(dealerId: string, userId: string, id: string, reply: string | null) {
    const updated = await db.$transaction(async (tx) => {
      await lockDealer(tx, dealerId);
      await requireDealerRole(dealerId, userId, ['OWNER', 'MANAGER'], tx);
      return tx.review.updateMany({
        where: { id, dealerId, ...visible },
        data: { reply, repliedAt: reply ? new Date() : null },
      });
    });
    if (!updated.count) throw new NotFoundException('Review not found.');
    return { id };
  }

  async helpful(dealerId: string, userId: string, id: string, helpful: boolean) {
    return db.$transaction(async (tx) => {
      await lockDealer(tx, dealerId);
      const row = await tx.review.findFirst({ where: { id, dealerId, ...visible } });
      if (!row) throw new NotFoundException('Review not found.');
      if (row.reviewerId === userId)
        throw new ForbiddenException('You cannot vote on your own review.');
      if (await tx.dealerStaff.findUnique({ where: { dealerId_userId: { dealerId, userId } } }))
        throw new ForbiddenException('You cannot vote on reviews of your dealership.');
      if (helpful)
        await tx.reviewHelpfulVote.createMany({
          data: { reviewId: id, userId },
          skipDuplicates: true,
        });
      else await tx.reviewHelpfulVote.deleteMany({ where: { reviewId: id, userId } });
      return { id };
    });
  }
}
