import { canAccessDealerListing } from '../dealers/dealer-access';
import { conversationParticipant } from '../conversations/conversation-access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  db,
  type Prisma,
  type Report,
  type FraudFlag,
  type ReportEntityType,
} from '@vehicles-marketplace/db';
import { createId, money } from '@vehicles-marketplace/utils';
import {
  ReportReasonSchema,
  FraudFlagTypeSchema,
  type ModerationItem,
  type ModerationQueueQuery,
  type ModerationDecision,
  type ReportRequest,
  ModerationSourceSchema,
  type ModerationAppealRequestSchema,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { revokeUserSessions } from '../auth/session-invalidation';
import { ConversationsGateway } from '../conversations/conversations.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { lockBlockPair } from './blocking';

type Source = z.infer<typeof ModerationSourceSchema>;
const PAGE_SIZE = 25;
const DAY = 24 * 60 * 60 * 1000;

const reportSeverity = {
  MISLEADING_LISTING: 'MEDIUM',
  INAPPROPRIATE_CONTENT: 'MEDIUM',
  SUSPECTED_SCAM: 'HIGH',
  ALREADY_SOLD: 'LOW',
  SPAM: 'MEDIUM',
  HARASSMENT: 'HIGH',
  OTHER: 'LOW',
} as const;
const fraudSeverity = {
  DUPLICATE_PHOTO_SUSPECTED: 'HIGH',
  SUSPICIOUSLY_LOW_PRICE: 'HIGH',
  DUPLICATE_REGISTRATION: 'HIGH',
  DEALER_VOLUME_HEURISTIC: 'MEDIUM',
  SUSPECTED_OFFPLATFORM_CONTACT: 'MEDIUM',
  UNUSUAL_LOCATION_CHANGE: 'MEDIUM',
} as const;

function reportItem(row: Report): ModerationItem {
  return {
    ...row,
    source: 'REPORT',
    severity: reportSeverity[row.reason],
    createdAt: row.createdAt.toISOString(),
  };
}
function flagItem(row: FraudFlag): ModerationItem {
  return {
    id: row.id,
    source: 'FRAUD_FLAG',
    entityType: row.entityType,
    entityId: row.entityId,
    reason: row.flagType,
    details: JSON.stringify(row.details, null, 2),
    status: row.status,
    severity: fraudSeverity[row.flagType],
    createdAt: row.createdAt.toISOString(),
  };
}
function newest(a: ModerationItem, b: ModerationItem) {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}
const identity = { id: true, displayName: true, bannedAt: true, isAdmin: true } as const;

@Injectable()
export class ModerationService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly gateway: ConversationsGateway,
  ) {}

  async report(reporterId: string, input: ReportRequest) {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'report:' + reporterId}, 0))`;
      const count = await tx.report.count({
        where: { reporterId, createdAt: { gte: new Date(Date.now() - DAY) } },
      });
      if (count >= 20)
        throw new HttpException(
          'You can submit up to 20 reports in 24 hours. Please try again later.',
          429,
        );
      const { entityType, entityId } = input;
      if (entityType === 'LISTING') {
        const listing = await tx.listing.findFirst({
          where: { id: entityId, status: { in: ['LIVE', 'RESERVED'] } },
          select: { sellerId: true, dealerId: true },
        });
        if (!listing) throw new NotFoundException('Listing not found');
        if (await canAccessDealerListing(listing, reporterId, tx))
          throw new BadRequestException('You cannot report your own listing.');
      } else if (entityType === 'MESSAGE') {
        const message = await tx.message.findFirst({
          where: {
            id: entityId,
            conversation: conversationParticipant(reporterId),
          },
          select: { senderId: true },
        });
        if (!message) throw new NotFoundException('Message not found');
        if (message.senderId === reporterId)
          throw new BadRequestException('You cannot report your own message.');
      } else if (entityType === 'REVIEW') {
        const review = await tx.review.findFirst({
          where: { id: entityId, hiddenAt: null, deletedAt: null },
        });
        if (!review) throw new NotFoundException('Review not found');
        if (review.reviewerId === reporterId)
          throw new BadRequestException('You cannot report your own review.');
      } else {
        if (entityId === reporterId) throw new BadRequestException('You cannot report yourself.');
        if (!(await tx.user.findUnique({ where: { id: entityId }, select: { id: true } })))
          throw new NotFoundException('User not found');
      }
      const id = createId('rpt');
      await tx.report.create({ data: { id, reporterId, ...input } });
      return { id };
    });
  }

  async block(blockerId: string, blockedUserId: string) {
    if (blockerId === blockedUserId) throw new BadRequestException('You cannot block yourself.');
    await db.$transaction(async (tx) => {
      await lockBlockPair(tx, blockerId, blockedUserId);
      if (!(await tx.user.findUnique({ where: { id: blockedUserId }, select: { id: true } })))
        throw new NotFoundException('User not found');
      await tx.blockedUser.createMany({
        data: { id: createId('blk'), blockerId, blockedUserId },
        skipDuplicates: true,
      });
    });
    this.gateway.disconnectPair(blockerId, blockedUserId);
    return { id: blockedUserId };
  }

  async unblock(blockerId: string, blockedUserId: string) {
    await db.$transaction(async (tx) => {
      await lockBlockPair(tx, blockerId, blockedUserId);
      await tx.blockedUser.deleteMany({ where: { blockerId, blockedUserId } });
    });
    return { id: blockedUserId };
  }

  async blocked(blockerId: string) {
    const rows = await db.blockedUser.findMany({
      where: { blockerId },
      orderBy: { createdAt: 'desc' },
      include: { blockedUser: { select: { id: true, displayName: true } } },
    });
    return rows.map(({ blockedUser, createdAt }) => ({
      id: blockedUser.id,
      displayName: blockedUser.displayName || 'Marketplace user',
      createdAt: createdAt.toISOString(),
    }));
  }

  async queue(query: ModerationQueueQuery) {
    const { source, entityType, reason, severity, page } = query;
    const reportReasons = ReportReasonSchema.options.filter(
      (value) => (!reason || value === reason) && (!severity || reportSeverity[value] === severity),
    );
    const flagReasons = FraudFlagTypeSchema.options.filter(
      (value) => (!reason || value === reason) && (!severity || fraudSeverity[value] === severity),
    );
    const rw = {
      status: 'OPEN',
      entityType,
      reason: { in: reportReasons },
    } satisfies Prisma.ReportWhereInput;
    const fw = {
      status: 'OPEN',
      entityType: entityType === 'REVIEW' ? undefined : entityType,
      flagType: { in: flagReasons },
    } satisfies Prisma.FraudFlagWhereInput;
    const orderBy = [{ createdAt: 'desc' }, { id: 'desc' }] as const;
    const take = page * PAGE_SIZE;
    const [reports, flags, reportCount, flagCount] = await Promise.all([
      source === 'FRAUD_FLAG' ? [] : db.report.findMany({ where: rw, orderBy: [...orderBy], take }),
      source === 'REPORT' || entityType === 'REVIEW'
        ? []
        : db.fraudFlag.findMany({ where: fw, orderBy: [...orderBy], take }),
      source === 'FRAUD_FLAG' ? 0 : db.report.count({ where: rw }),
      source === 'REPORT' || entityType === 'REVIEW' ? 0 : db.fraudFlag.count({ where: fw }),
    ]);
    const items = [...reports.map(reportItem), ...flags.map(flagItem)]
      .sort(newest)
      .slice(take - PAGE_SIZE, take);
    const total = reportCount + flagCount;
    return {
      items: await Promise.all(
        items.map(async (item) => ({
          ...item,
          content: await this.content(db, item.entityType, item.entityId),
        })),
      ),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    };
  }

  private async content(
    tx: Prisma.TransactionClient,
    entityType: ReportEntityType,
    entityId: string,
  ) {
    if (entityType === 'USER') {
      const user = await tx.user.findUnique({
        where: { id: entityId },
        select: { ...identity, email: true, createdAt: true },
      });
      return (
        user && {
          title: user.displayName || user.email,
          text: `${user.email} - Joined ${user.createdAt.toISOString().slice(0, 10)}`,
          userId: user.id,
          userName: user.displayName,
          banned: !!user.bannedAt,
          isAdmin: user.isAdmin,
        }
      );
    }
    if (entityType === 'LISTING') {
      const listing = await tx.listing.findUnique({
        where: { id: entityId },
        include: {
          seller: { select: identity },
          vehicle: { select: { derivative: { select: { name: true } } } },
        },
      });
      return (
        listing && {
          title: listing.title || listing.vehicle.derivative?.name || 'Vehicle listing',
          text: [money(listing.pricePence), listing.description].filter(Boolean).join('\n'),
          listingStatus: listing.status,
          userId: listing.sellerId,
          userName: listing.seller.displayName,
          banned: !!listing.seller.bannedAt,
          isAdmin: listing.seller.isAdmin,
        }
      );
    }
    if (entityType === 'REVIEW') {
      const review = await tx.review.findUnique({
        where: { id: entityId },
        include: { reviewer: { select: identity }, dealer: true },
      });
      return (
        review && {
          title: review.dealer.businessName + ' review',
          text: [review.rating + '/5', review.title, review.comment, review.reply]
            .filter(Boolean)
            .join('\n'),
          userId: review.reviewerId,
          userName: review.reviewer.displayName,
          banned: !!review.reviewer.bannedAt,
          isAdmin: review.reviewer.isAdmin,
        }
      );
    }
    const message = await tx.message.findUnique({
      where: { id: entityId },
      include: { sender: { select: identity } },
    });
    return (
      message && {
        title: 'Conversation message',
        text: message.body,
        userId: message.senderId,
        userName: message.sender.displayName,
        banned: !!message.sender.bannedAt,
        isAdmin: message.sender.isAdmin,
      }
    );
  }

  async history(entityType: ReportEntityType, entityId: string) {
    const where = { entityType, entityId };
    const [reports, flags, actions] = await Promise.all([
      db.report.findMany({ where }),
      entityType === 'REVIEW' ? [] : db.fraudFlag.findMany({ where: { entityType, entityId } }),
      db.moderationAction.findMany({
        where: entityType === 'USER' ? { OR: [where, { targetUserId: entityId }] } : where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    return {
      items: [...reports.map(reportItem), ...flags.map(flagItem)].sort(newest),
      actions: actions.map((action) => ({
        ...action,
        source: ModerationSourceSchema.parse(action.source),
        createdAt: action.createdAt.toISOString(),
      })),
    };
  }

  async decide(moderatorId: string, source: Source, id: string, decision: ModerationDecision) {
    const result = await db.$transaction(async (tx) => {
      const row =
        source === 'REPORT'
          ? await tx.report.findUnique({ where: { id } })
          : await tx.fraudFlag.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Moderation item not found');
      const { entityType, entityId } = row;
      const { action, reason } = decision;
      const dismiss = action === 'DISMISS';
      const claimed =
        source === 'REPORT'
          ? await tx.report.updateMany({
              where: { id, status: 'OPEN' },
              data: { status: dismiss ? 'DISMISSED' : 'RESOLVED' },
            })
          : await tx.fraudFlag.updateMany({
              where: { id, status: 'OPEN' },
              data: {
                status: dismiss ? 'DISMISSED' : 'CONFIRMED',
                reviewedBy: moderatorId,
                reviewedAt: new Date(),
              },
            });
      if (!claimed.count) throw new ConflictException('This item has already been reviewed.');
      const content = await this.content(tx, entityType, entityId);
      if (!dismiss && !content)
        throw new NotFoundException('The reported content no longer exists.');
      const targetUserId = content?.userId;
      if (action === 'SUSPEND_LISTING') {
        if (entityType !== 'LISTING')
          throw new BadRequestException('Only listings can be suspended.');
        const updated = await tx.listing.updateMany({
          where: { id: entityId, status: { not: 'SUSPENDED' } },
          data: { status: 'SUSPENDED' },
        });
        if (!updated.count) throw new ConflictException('This listing is already suspended.');
      }
      if (action === 'HIDE_REVIEW') {
        if (entityType !== 'REVIEW') throw new BadRequestException('Only reviews can be hidden.');
        const updated = await tx.review.updateMany({
          where: { id: entityId, hiddenAt: null },
          data: { hiddenAt: new Date() },
        });
        if (!updated.count) throw new ConflictException('This review is already hidden.');
      }
      if (action === 'BAN_USER' && content) {
        if (content.isAdmin || targetUserId === moderatorId)
          throw new ForbiddenException('Administrator accounts cannot be banned here.');
        const updated = await tx.user.updateMany({
          where: { id: content.userId, bannedAt: null, isAdmin: false },
          data: { bannedAt: new Date() },
        });
        if (!updated.count) throw new ConflictException('This user is already banned.');
        await revokeUserSessions(tx, content.userId);
      }
      const actionId = createId('mod');
      await tx.moderationAction.create({
        data: {
          id: actionId,
          moderatorId,
          entityType,
          entityId,
          action,
          reason,
          source,
          sourceId: id,
          targetUserId,
        },
      });
      if (action === 'WARN' && targetUserId) {
        await this.notifications.notify(
          targetUserId,
          'MODERATION_WARNING',
          'Moderation warning',
          reason ||
            'Our moderation team issued a warning about your activity. Contact support if you have questions.',
          {},
          { tx, eventKey: actionId },
        );
      }
      return { id: actionId, targetUserId };
    });
    if (decision.action === 'BAN_USER' && result.targetUserId)
      this.gateway.disconnectUser(result.targetUserId);
    return { id: result.id };
  }

  async appeal(input: z.infer<typeof ModerationAppealRequestSchema>) {
    const id = createId('apl');
    await db.moderationAppeal.create({ data: { id, ...input } });
    return { id };
  }

  async appeals() {
    const rows = await db.moderationAppeal.findMany({
      where: { reviewedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  async reviewAppeal(moderatorId: string, id: string) {
    const result = await db.moderationAppeal.updateMany({
      where: { id, reviewedAt: null },
      data: { reviewedAt: new Date(), reviewedBy: moderatorId },
    });
    if (!result.count) throw new NotFoundException('Open appeal not found');
    return { id };
  }
}
