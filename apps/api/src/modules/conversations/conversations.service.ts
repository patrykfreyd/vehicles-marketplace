import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import heicConvert from 'heic-convert';
import sharp from 'sharp';
import { db, recordFraudFlag, type Prisma } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import { createId } from '@vehicles-marketplace/utils';
import type { ConversationMessage, ConversationSummary } from '@vehicles-marketplace/validation';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { isHeicMimeType } from '../media/media.constants';
import { NotificationsService } from '../notifications/notifications.service';
import { blockPair, lockBlockPair, requireUnblocked } from '../moderation/blocking';
import { canAccessDealerListing, listingSellerRecipients } from '../dealers/dealer-access';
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
} from './conversation-message';
import { ConversationsGateway } from './conversations.gateway';
import { detectOffPlatformContact } from './off-platform-contact';

const PAGE_SIZE = 25;
const IMAGE_DIMENSION = 1600;
const IMAGE_OPTIONS = { limitInputPixels: 40_000_000 };
const IMAGE_MIME = 'image/jpeg';
const MESSAGE_ORDER = [
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.MessageOrderByWithRelationInput[];

function conversationInclude(userId: string) {
  return {
    listing: {
      select: {
        title: true,
        dealer: { select: { businessName: true } },
        vehicle: { select: { derivative: { select: { name: true } } } },
      },
    },
    buyer: { select: { displayName: true } },
    seller: { select: { displayName: true } },
    messages: { take: 1, orderBy: MESSAGE_ORDER, include: MESSAGE_INCLUDE },
    _count: { select: { messages: { where: { readAt: null, senderId: { not: userId } } } } },
  } satisfies Prisma.ConversationInclude;
}

function toConversation(
  row: Prisma.ConversationGetPayload<{ include: ReturnType<typeof conversationInclude> }>,
  userId: string,
): ConversationSummary {
  const isBuyer = row.buyerId === userId;
  return {
    id: row.id,
    listingId: row.listingId,
    listingTitle:
      row.listing.title?.trim() || row.listing.vehicle.derivative?.name || 'Vehicle listing',
    role: isBuyer ? 'buyer' : 'seller',
    participantId: isBuyer ? row.sellerId : row.buyerId,
    participantName:
      (isBuyer
        ? row.listing.dealer?.businessName || row.seller.displayName
        : row.buyer.displayName) || (isBuyer ? 'Seller' : 'Buyer'),
    lastMessage: row.messages[0] ? toMessage(row.messages[0]) : null,
    unreadCount: row._count.messages,
  };
}

export async function resizeMessageImage(file: Express.Multer.File) {
  try {
    const source = sharp(file.buffer, IMAGE_OPTIONS);
    const { format } = await source.metadata();
    if (format === 'heif' && isHeicMimeType(file.mimetype)) {
      const jpeg = await heicConvert({ buffer: file.buffer, format: 'JPEG', quality: 1 });
      return await resize(sharp(Buffer.from(jpeg), IMAGE_OPTIONS));
    }
    if (!['jpeg', 'png', 'webp', 'heif'].includes(format ?? ''))
      throw new Error('Unsupported image format');
    return await resize(source);
  } catch {
    throw new UnsupportedMediaTypeException('Choose a valid JPEG, PNG, WebP, AVIF or HEIC photo.');
  }
}

function resize(image: ReturnType<typeof sharp>) {
  return image
    .autoOrient()
    .resize(IMAGE_DIMENSION, IMAGE_DIMENSION, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 85 })
    .toBuffer();
}

@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);

  constructor(
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly gateway: ConversationsGateway,
  ) {}

  async start(userId: string, listingId: string) {
    const where = { listingId_buyerId: { listingId, buyerId: userId } };
    const include = conversationInclude(userId);
    const existing = await db.conversation.findUnique({ where, include });
    if (existing) {
      await requireUnblocked(existing.buyerId, existing.sellerId);
      return toConversation(existing, userId);
    }

    const listing = await db.listing.findFirst({
      where: { id: listingId, status: { in: ['LIVE', 'RESERVED'] } },
      select: { sellerId: true, dealerId: true },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (await canAccessDealerListing(listing, userId))
      throw new BadRequestException('You cannot message your own advert.');

    // A native ON CONFLICT handles repeat clicks and concurrent starts.
    await db.$transaction(async (tx) => {
      await lockBlockPair(tx, userId, listing.sellerId);
      await requireUnblocked(userId, listing.sellerId, tx);
      await tx.conversation.createMany({
        data: { id: createId('conv'), listingId, buyerId: userId, sellerId: listing.sellerId },
        skipDuplicates: true,
      });
    });
    return toConversation(await db.conversation.findUniqueOrThrow({ where, include }), userId);
  }

  async list(userId: string) {
    const visible = {
      blocks: { none: { blockedUserId: userId } },
      blockedBy: { none: { blockerId: userId } },
    };
    const rows = await db.conversation.findMany({
      where: {
        OR: [
          { buyerId: userId, seller: visible },
          { ...conversationSeller(userId), lastMessageAt: { not: null }, buyer: visible },
        ],
      },
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      include: conversationInclude(userId),
    });
    return Promise.all(
      rows.map(async (row) => ({
        ...toConversation(row, userId),
        unreadCount:
          row.buyerId === userId
            ? row._count.messages
            : await db.message.count({
                where: { conversationId: row.id, senderId: row.buyerId, readAt: null },
              }),
      })),
    );
  }

  async history(userId: string, id: string, before?: string) {
    const conversation = await db.conversation.findFirst({
      where: { id, ...conversationParticipant(userId) },
      include: conversationInclude(userId),
    });
    if (!conversation) throw new NotFoundException('Conversation not found');
    if (
      before &&
      !(await db.message.findFirst({
        where: { id: before, conversationId: id },
        select: { id: true },
      }))
    )
      throw new BadRequestException('Invalid message cursor.');
    const rows = await db.message.findMany({
      where: { conversationId: id },
      orderBy: MESSAGE_ORDER,
      include: MESSAGE_INCLUDE,
      ...(before ? { cursor: { id: before }, skip: 1 } : {}),
      take: PAGE_SIZE + 1,
    });
    return {
      conversation: {
        ...toConversation(conversation, userId),
        unreadCount:
          conversation.buyerId === userId
            ? conversation._count.messages
            : await db.message.count({
                where: { conversationId: id, senderId: conversation.buyerId, readAt: null },
              }),
        blocked: !!(await db.blockedUser.findFirst({
          where: {
            OR: [
              blockPair(conversation.buyerId, conversation.sellerId),
              blockPair(conversation.buyerId, userId),
            ],
          },
          select: { id: true },
        })),
      },
      items: rows.slice(0, PAGE_SIZE).reverse().map(toMessage),
      nextCursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1]?.id : undefined,
    };
  }

  async send(userId: string, id: string, body: string, file?: Express.Multer.File) {
    const conversation = await requireConversation(id, userId);
    if (!body && !file) throw new BadRequestException('Enter a message or attach a photo.');
    const attachmentId = file ? createId('att') : undefined;
    // Express static serving excludes this dot directory. Clients fetch through the participant-only route.
    const path = attachmentId && `.messages/${attachmentId}.jpg`;
    let message: ConversationMessage;
    const contact = detectOffPlatformContact(body);
    try {
      if (file && path) await this.storage.upload(await resizeMessageImage(file), path);
      message = await db.$transaction(
        async (tx) => {
          // Serialize sends so the first enquiry and the inbox's last activity agree.
          const current = await lockConversation(tx, id, userId);
          const first = current.lastMessageAt === null;
          const fromBuyer = conversation.buyerId === userId;
          if (first && !fromBuyer)
            throw new ConflictException('Wait for the buyer to send a message.');

          const row = await appendMessage(
            tx,
            {
              conversationId: id,
              senderId: userId,
              body,
              ...(attachmentId && path
                ? { attachments: { create: { id: attachmentId, path, mimeType: IMAGE_MIME } } }
                : {}),
            },
            current.lastMessageAt,
            fromBuyer ? conversation.listingId : undefined,
          );
          if (contact) {
            await recordFraudFlag(
              tx,
              {
                entityType: 'MESSAGE',
                entityId: row.id,
                flagType: 'SUSPECTED_OFFPLATFORM_CONTACT',
                details: {
                  senderId: userId,
                  conversationId: id,
                  listingId: conversation.listingId,
                  ...contact,
                },
              },
              [row.id],
            );
          }

          const recipients = fromBuyer
            ? await listingSellerRecipients(
                conversation.listingId,
                conversation.sellerId,
                tx,
                conversation.buyerId,
              )
            : [conversation.buyerId];
          for (const recipient of recipients) {
            if (
              this.gateway.bothConnected(id, conversation.buyerId, fromBuyer ? recipient : userId)
            )
              continue;
            await this.notifications.notify(
              recipient,
              first ? 'NEW_ENQUIRY' : 'NEW_MESSAGE',
              first ? 'New enquiry' : 'New message',
              first
                ? 'A buyer sent a message about your advert.'
                : 'You have a new message in your conversation.',
              {
                listingId: conversation.listingId,
                conversationId: id,
                listingTitle: current.listingTitle ?? undefined,
              },
              { tx, eventKey: row.id },
            );
          }
          return row;
        },
        { timeout: 15_000 },
      );
    } catch (error) {
      if (path)
        await this.storage
          .delete(path)
          .catch(() => this.logger.warn('Unable to remove unused message photo'));
      throw error;
    }
    this.gateway.emit(id, 'message:new', message);
    return contact
      ? {
          ...message,
          safetyWarning:
            'For your safety, avoid sharing contact details before verifying the other person.',
        }
      : message;
  }

  async read(userId: string, id: string, through?: string) {
    const conversation = await requireConversation(id, userId);
    const cursor =
      through && (await db.message.findFirst({ where: { id: through, conversationId: id } }));
    if (through && !cursor) throw new BadRequestException('Invalid message cursor.');
    const readAt = new Date();
    const messages = await db.message.updateManyAndReturn({
      where: {
        conversationId: id,
        senderId: conversation.buyerId === userId ? { not: userId } : conversation.buyerId,
        readAt: null,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lte: cursor.id } },
              ],
            }
          : {}),
      },
      data: { readAt },
      select: { id: true },
    });
    const receipt = {
      messageIds: messages.map(({ id: messageId }) => messageId),
      readAt: readAt.toISOString(),
    };
    if (messages.length) this.gateway.emit(id, 'message:read', receipt);
    return receipt;
  }

  async attachment(userId: string, id: string, attachmentId: string) {
    await requireConversation(id, userId);
    const attachment = await db.messageAttachment.findFirst({
      where: { id: attachmentId, message: { conversationId: id } },
    });
    if (!attachment) throw new NotFoundException('Photo not found');
    const buffer = await this.storage
      .download(attachment.path)
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') throw new NotFoundException('Photo not found');
        throw error;
      });
    return { buffer, mimeType: attachment.mimeType };
  }
}
