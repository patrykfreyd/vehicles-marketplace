import { lockDealer } from '../dealers/dealer-access';
import { conversationParticipant } from './conversation-access';
import { lockBlockPair, requireUnblocked } from '../moderation/blocking';
import { NotFoundException } from '@nestjs/common';
import {
  dailyMetricsId,
  utcDay,
  type Offer,
  type Prisma,
  type ViewingRequest,
} from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import type {
  ConversationMessage,
  Offer as OfferDto,
  ViewingRequest as ViewingDto,
} from '@vehicles-marketplace/validation';

export const MESSAGE_INCLUDE = {
  attachments: { select: { id: true, mimeType: true } },
  offer: true,
  viewingRequest: true,
} satisfies Prisma.MessageInclude;

function toOffer({ createdAt, respondedAt, ...offer }: Offer): OfferDto {
  return {
    ...offer,
    createdAt: createdAt.toISOString(),
    respondedAt: respondedAt?.toISOString() ?? null,
  };
}

export function toViewing({
  proposedAt,
  alternativeAt,
  confirmedAt,
  createdAt,
  respondedAt,
  jobsScheduledAt: _,
  ...viewing
}: ViewingRequest): ViewingDto {
  return {
    ...viewing,
    proposedAt: proposedAt.toISOString(),
    alternativeAt: alternativeAt?.toISOString() ?? null,
    confirmedAt: confirmedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    respondedAt: respondedAt?.toISOString() ?? null,
  };
}

export function toMessage({
  offer,
  viewingRequest,
  createdAt,
  readAt,
  ...message
}: Prisma.MessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>): ConversationMessage {
  return {
    ...message,
    createdAt: createdAt.toISOString(),
    readAt: readAt?.toISOString() ?? null,
    ...(offer ? { offer: toOffer(offer) } : {}),
    ...(viewingRequest ? { viewingRequest: toViewing(viewingRequest) } : {}),
  };
}

export async function lockConversation(tx: Prisma.TransactionClient, id: string, userId?: string) {
  const [conversation] = await tx.$queryRaw<
    {
      lastMessageAt: Date | null;
      listingTitle: string | null;
      buyerId: string;
      sellerId: string;
      dealerId: string | null;
    }[]
  >`
    SELECT c.last_message_at AS "lastMessageAt", l.title AS "listingTitle", c.buyer_id AS "buyerId", c.seller_id AS "sellerId", l.dealer_id AS "dealerId"
    FROM conversations c
    JOIN listings l ON l.id = c.listing_id
    WHERE c.id = ${id}
    FOR UPDATE OF c
  `;
  if (!conversation) throw new NotFoundException('Conversation not found');
  if (conversation.dealerId && userId !== conversation.buyerId)
    await lockDealer(tx, conversation.dealerId);
  if (
    userId &&
    !(await tx.conversation.findFirst({
      where: { id, ...conversationParticipant(userId) },
      select: { id: true },
    }))
  )
    throw new NotFoundException('Conversation not found');
  await lockBlockPair(tx, conversation.buyerId, conversation.sellerId);
  if (userId && userId !== conversation.buyerId && userId !== conversation.sellerId) {
    await lockBlockPair(tx, conversation.buyerId, userId);
    await requireUnblocked(conversation.buyerId, userId, tx);
  }
  await requireUnblocked(conversation.buyerId, conversation.sellerId, tx);
  return conversation;
}

export async function appendMessage(
  tx: Prisma.TransactionClient,
  data: Omit<Prisma.MessageUncheckedCreateInput, 'id' | 'createdAt'>,
  lastMessageAt: Date | null,
  buyerListingId?: string,
) {
  const createdAt = new Date(Math.max(Date.now(), (lastMessageAt?.getTime() ?? 0) + 1));
  const message = await tx.message.create({
    data: { ...data, id: createId('msg'), createdAt },
    include: MESSAGE_INCLUDE,
  });
  await tx.conversation.update({
    where: { id: data.conversationId },
    data: { lastMessageAt: createdAt },
  });

  if (buyerListingId) {
    const dayStart = utcDay(createdAt.getTime());
    const id = dailyMetricsId(buyerListingId, dayStart);
    await tx.listingMetricsDaily.upsert({
      where: { id },
      create: { id, listingId: buyerListingId, date: new Date(dayStart), messages: 1 },
      update: { messages: { increment: 1 } },
    });
  }
  return toMessage(message);
}
