import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { db, type Conversation, type ListingStatus, type Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import {
  VIEWING_FOLLOWUP_DELAY_MS,
  type ConversationRole,
  type ViewingEntry,
  type ViewingOutcome,
} from '@vehicles-marketplace/validation';
import { listingSellerRecipients } from '../dealers/dealer-access';
import { canTransitionListing } from '../listings/listing-status';
import { NotificationsService } from '../notifications/notifications.service';
import { ViewingNotifications } from '../notifications/viewing-notifications';
import {
  conversationParticipant,
  conversationSeller,
  requireConversation,
} from './conversation-access';
import {
  appendMessage,
  lockConversation,
  MESSAGE_INCLUDE,
  toMessage,
  toViewing,
} from './conversation-message';
import { ConversationsGateway } from './conversations.gateway';

type OfferResponse =
  | { action: 'accept' | 'decline' | 'accept-counter' }
  | { action: 'counter'; counterAmountPence: number };

type ViewingResponse =
  | { action: 'accept' | 'decline' | 'accept-alternative' }
  | { action: 'suggest-alternative'; alternativeAt: string }
  | { action: 'outcome'; outcome: ViewingOutcome };

function requireRole(conversation: Conversation, userId: string, role: ConversationRole) {
  if ((conversation.buyerId === userId) !== (role === 'buyer'))
    throw new ForbiddenException(`Only the ${role} can take this action.`);
}

function requireFuture(time: Date) {
  if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now())
    throw new BadRequestException('Choose a viewing time in the future.');
  return time;
}

const offerMessages = {
  accept: [
    'OFFER_ACCEPTED',
    'Offer accepted',
    'The seller accepted your offer and reserved the vehicle.',
  ],
  decline: ['OFFER_DECLINED', 'Offer declined', 'The seller declined your offer.'],
  counter: ['OFFER_COUNTERED', 'Counteroffer received', 'The seller suggested a different price.'],
  'accept-counter': [
    'OFFER_ACCEPTED',
    'Counteroffer accepted',
    'The buyer accepted your counteroffer and the vehicle is reserved.',
  ],
} as const;

@Injectable()
export class ArrangementsService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly viewingNotifications: ViewingNotifications,
    private readonly gateway: ConversationsGateway,
  ) {}

  async createOffer(userId: string, conversationId: string, amountPence: number) {
    const conversation = await requireConversation(conversationId, userId);
    requireRole(conversation, userId, 'buyer');
    const { message, withdrawn } = await db.$transaction(async (tx) => {
      const current = await lockConversation(tx, conversationId, userId);
      // A counter and its replacement both acquire this lock before updating.
      const previous = await tx.offer.updateManyAndReturn({
        where: { conversationId, status: { in: ['PENDING', 'COUNTERED'] } },
        data: { status: 'WITHDRAWN', respondedAt: new Date() },
        select: { id: true },
      });
      const withdrawn = [];
      for (const { id } of previous) {
        withdrawn.push(
          toMessage(
            await tx.message.update({
              where: { offerId: id },
              data: { revision: { increment: 1 } },
              include: MESSAGE_INCLUDE,
            }),
          ),
        );
      }
      const offerId = createId('offer');
      await tx.offer.create({
        data: { id: offerId, conversationId, buyerId: userId, amountPence },
      });
      const message = await appendMessage(
        tx,
        {
          conversationId,
          senderId: userId,
          type: 'OFFER',
          body: 'Offer',
          offerId,
        },
        current.lastMessageAt,
        conversation.listingId,
      );
      await this.notifications.notifyRecipients(
        tx,
        await listingSellerRecipients(
          conversation.listingId,
          conversation.sellerId,
          tx,
          conversation.buyerId,
        ),
        'OFFER_RECEIVED',
        'New offer',
        'A buyer made an offer on your advert.',
        { listingId: conversation.listingId, conversationId },
        offerId,
      );
      return { message, withdrawn };
    });
    for (const updated of withdrawn) this.gateway.emit(conversationId, 'message:updated', updated);
    this.gateway.emit(conversationId, 'message:new', message);
    return { message, withdrawn };
  }

  async respondToOffer(userId: string, id: string, response: OfferResponse) {
    const existing = await db.offer.findFirst({
      where: { id, conversation: conversationParticipant(userId) },
      include: { conversation: true },
    });
    if (!existing) throw new NotFoundException('Offer not found');
    const { conversation, conversationId } = existing;
    const buyerResponse = response.action === 'accept-counter';
    requireRole(conversation, userId, buyerResponse ? 'buyer' : 'seller');
    const message = await db.$transaction(async (tx) => {
      await lockConversation(tx, conversationId, userId);
      const offer = await tx.offer.findUniqueOrThrow({ where: { id } });
      if (offer.status !== (buyerResponse ? 'COUNTERED' : 'PENDING')) {
        throw new ConflictException(
          offer.status === 'COUNTERED' && response.action === 'counter'
            ? 'You have already made a counteroffer.'
            : 'This offer is no longer awaiting that response.',
        );
      }
      const data =
        response.action === 'counter'
          ? { status: 'COUNTERED' as const, counterAmountPence: response.counterAmountPence }
          : {
              status: response.action === 'decline' ? ('DECLINED' as const) : ('ACCEPTED' as const),
            };
      const respondedAt = new Date();
      if (data.status === 'ACCEPTED') {
        await this.reserveListing(tx, conversation.listingId, respondedAt);
      }
      await tx.offer.update({ where: { id }, data: { ...data, respondedAt } });
      const updated = await tx.message.update({
        where: { offerId: id },
        data: { revision: { increment: 1 } },
        include: MESSAGE_INCLUDE,
      });
      const [type, title, body] = offerMessages[response.action];
      await this.notifications.notifyRecipients(
        tx,
        buyerResponse
          ? await listingSellerRecipients(
              conversation.listingId,
              conversation.sellerId,
              tx,
              conversation.buyerId,
            )
          : [conversation.buyerId],
        type,
        title,
        body,
        { listingId: conversation.listingId, conversationId },
        id,
      );
      return toMessage(updated);
    });
    this.gateway.emit(conversationId, 'message:updated', message);
    return message;
  }

  private async reserveListing(tx: Prisma.TransactionClient, listingId: string, reservedAt: Date) {
    const [listing] = await tx.$queryRaw<{ status: ListingStatus; reservedAt: Date | null }[]>`
      SELECT status, reserved_at AS "reservedAt"
      FROM listings
      WHERE id = ${listingId}
      FOR UPDATE
    `;
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.status === 'RESERVED' && listing.reservedAt) return;
    if (listing.status !== 'RESERVED' && !canTransitionListing(listing.status, 'RESERVED')) {
      throw new ConflictException('This listing is unavailable for reservation.');
    }
    await tx.listing.update({ where: { id: listingId }, data: { status: 'RESERVED', reservedAt } });
  }

  async createViewing(userId: string, conversationId: string, proposedAt: string) {
    const conversation = await requireConversation(conversationId, userId);
    requireRole(conversation, userId, 'buyer');
    const message = await db.$transaction(async (tx) => {
      const current = await lockConversation(tx, conversationId, userId);
      const viewingRequestId = createId('viewing');
      await tx.viewingRequest.create({
        data: {
          id: viewingRequestId,
          conversationId,
          buyerId: userId,
          proposedAt: requireFuture(new Date(proposedAt)),
        },
      });
      const message = await appendMessage(
        tx,
        {
          conversationId,
          senderId: userId,
          type: 'VIEWING_REQUEST',
          body: 'Viewing request',
          viewingRequestId,
        },
        current.lastMessageAt,
        conversation.listingId,
      );
      await this.notifications.notifyRecipients(
        tx,
        await listingSellerRecipients(
          conversation.listingId,
          conversation.sellerId,
          tx,
          conversation.buyerId,
        ),
        'VIEWING_REQUESTED',
        'Viewing requested',
        'A buyer proposed a time to view your vehicle.',
        { listingId: conversation.listingId, conversationId },
        viewingRequestId,
      );
      return message;
    });
    this.gateway.emit(conversationId, 'message:new', message);
    return message;
  }

  async respondToViewing(userId: string, id: string, response: ViewingResponse) {
    const existing = await db.viewingRequest.findFirst({
      where: { id, conversation: conversationParticipant(userId) },
      include: { conversation: true },
    });
    if (!existing) throw new NotFoundException('Viewing request not found');
    const { conversation, conversationId } = existing;
    const { action } = response;
    requireRole(
      conversation,
      userId,
      action === 'accept-alternative' || action === 'outcome' ? 'buyer' : 'seller',
    );
    const message = await db.$transaction(async (tx) => {
      await lockConversation(tx, conversationId, userId);
      const viewing = await tx.viewingRequest.findUniqueOrThrow({ where: { id } });
      const where = { viewingRequestId: id };
      const payload = { listingId: conversation.listingId, conversationId };
      const respondedAt = new Date();
      if (action === 'outcome') {
        if (
          !viewing.confirmedAt ||
          viewing.status !== 'ACCEPTED' ||
          respondedAt.getTime() < viewing.confirmedAt.getTime() + VIEWING_FOLLOWUP_DELAY_MS
        ) {
          throw new ConflictException(
            'The viewing follow-up is available two hours after the confirmed time.',
          );
        }
        if (viewing.outcome === response.outcome) {
          return toMessage(await tx.message.findUniqueOrThrow({ where, include: MESSAGE_INCLUDE }));
        }
        if (viewing.outcome)
          throw new ConflictException('An outcome has already been recorded for this viewing.');
        await tx.viewingRequest.update({ where: { id }, data: { outcome: response.outcome } });
      } else {
        if (viewing.status !== (action === 'accept-alternative' ? 'RESCHEDULED' : 'PENDING')) {
          throw new ConflictException(
            viewing.status === 'RESCHEDULED' && action === 'suggest-alternative'
              ? 'You have already suggested another time.'
              : 'This viewing request is no longer awaiting that response.',
          );
        }
        if (action === 'suggest-alternative') {
          const alternativeAt = requireFuture(new Date(response.alternativeAt));
          if (alternativeAt.getTime() === viewing.proposedAt.getTime())
            throw new BadRequestException('Choose a different viewing time.');
          await tx.viewingRequest.update({
            where: { id },
            data: { status: 'RESCHEDULED', alternativeAt, respondedAt },
          });
          await this.notifications.notify(
            conversation.buyerId,
            'VIEWING_ALTERNATIVE_SUGGESTED',
            'Alternative viewing time',
            'The seller suggested another time for your viewing.',
            payload,
            { tx, eventKey: id },
          );
        } else if (action === 'decline') {
          await tx.viewingRequest.update({
            where: { id },
            data: { status: 'DECLINED', respondedAt },
          });
        } else {
          const time = action === 'accept-alternative' ? viewing.alternativeAt : viewing.proposedAt;
          if (!time) throw new ConflictException('There is no alternative time to accept.');
          const confirmedAt = requireFuture(time);
          await tx.viewingRequest.update({
            where: { id },
            data: { status: 'ACCEPTED', confirmedAt, respondedAt },
          });
          await this.notifications.notifyRecipients(
            tx,
            action === 'accept-alternative'
              ? await listingSellerRecipients(
                  conversation.listingId,
                  conversation.sellerId,
                  tx,
                  conversation.buyerId,
                )
              : [conversation.buyerId],
            'VIEWING_ACCEPTED',
            'Viewing confirmed',
            'Your vehicle viewing time is confirmed.',
            payload,
            id,
          );
        }
      }
      return toMessage(
        await tx.message.update({
          where,
          data: { revision: { increment: 1 } },
          include: MESSAGE_INCLUDE,
        }),
      );
    });
    this.gateway.emit(conversationId, 'message:updated', message);
    if (action === 'accept' || action === 'accept-alternative')
      void this.viewingNotifications.trySchedule(id);
    return message;
  }

  async viewings(userId: string, role: ConversationRole): Promise<ViewingEntry[]> {
    const rows = await db.viewingRequest.findMany({
      where: { conversation: role === 'buyer' ? { buyerId: userId } : conversationSeller(userId) },
      include: {
        conversation: {
          select: {
            listing: {
              select: {
                title: true,
                dealer: { select: { businessName: true } },
                vehicle: { select: { derivative: { select: { name: true } } } },
              },
            },
            buyer: { select: { displayName: true } },
            seller: { select: { displayName: true } },
          },
        },
      },
    });
    return rows.map(({ conversation, ...viewing }) => ({
      viewing: toViewing(viewing),
      listingTitle:
        conversation.listing.title?.trim() ||
        conversation.listing.vehicle.derivative?.name ||
        'Vehicle listing',
      participantName:
        role === 'buyer'
          ? conversation.listing.dealer?.businessName || conversation.seller.displayName || 'Seller'
          : conversation.buyer.displayName || 'Buyer',
    }));
  }
}
