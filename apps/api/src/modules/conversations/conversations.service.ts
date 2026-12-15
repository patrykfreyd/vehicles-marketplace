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
import { dailyMetricsId, db, utcDay, type Prisma } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import { createId } from '@vehicles-marketplace/utils';
import type { ConversationMessage, ConversationSummary } from '@vehicles-marketplace/validation';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { isHeicMimeType } from '../media/media.constants';
import { NotificationsService } from '../notifications/notifications.service';
import { conversationParticipant, requireConversation } from './conversation-access';
import { ConversationsGateway } from './conversations.gateway';

const PAGE_SIZE = 25;
const IMAGE_DIMENSION = 1600;
const IMAGE_OPTIONS = { limitInputPixels: 40_000_000 };
const IMAGE_MIME = 'image/jpeg';
const MESSAGE_ORDER = [
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.MessageOrderByWithRelationInput[];
const MESSAGE_INCLUDE = {
  attachments: { select: { id: true, mimeType: true } },
} satisfies Prisma.MessageInclude;

function conversationInclude(userId: string) {
  return {
    listing: {
      select: { title: true, vehicle: { select: { derivative: { select: { name: true } } } } },
    },
    buyer: { select: { displayName: true } },
    seller: { select: { displayName: true } },
    messages: { take: 1, orderBy: MESSAGE_ORDER, include: MESSAGE_INCLUDE },
    _count: { select: { messages: { where: { senderId: { not: userId }, readAt: null } } } },
  } satisfies Prisma.ConversationInclude;
}

function toMessage(
  message: Prisma.MessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>,
): ConversationMessage {
  return {
    ...message,
    createdAt: message.createdAt.toISOString(),
    readAt: message.readAt?.toISOString() ?? null,
  };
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
    participantName:
      (isBuyer ? row.seller : row.buyer).displayName || (isBuyer ? 'Seller' : 'Buyer'),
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
    if (existing) return toConversation(existing, userId);

    const listing = await db.listing.findFirst({
      where: { id: listingId, status: { in: ['LIVE', 'RESERVED'] } },
      select: { sellerId: true },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId === userId)
      throw new BadRequestException('You cannot message your own advert.');

    // A native ON CONFLICT handles repeat clicks and concurrent starts.
    await db.conversation.createMany({
      data: { id: createId('conv'), listingId, buyerId: userId, sellerId: listing.sellerId },
      skipDuplicates: true,
    });
    return toConversation(await db.conversation.findUniqueOrThrow({ where, include }), userId);
  }

  async list(userId: string) {
    const rows = await db.conversation.findMany({
      where: { OR: [{ buyerId: userId }, { sellerId: userId, lastMessageAt: { not: null } }] },
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      include: conversationInclude(userId),
    });
    return rows.map((row) => toConversation(row, userId));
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
      conversation: toConversation(conversation, userId),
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
    try {
      if (file && path) await this.storage.upload(await resizeMessageImage(file), path);
      message = await db.$transaction(
        async (tx) => {
          // Serialize sends so the first enquiry and the inbox's last activity agree.
          const [current] = await tx.$queryRaw<
            { lastMessageAt: Date | null; listingTitle: string | null }[]
          >`
          SELECT c.last_message_at AS "lastMessageAt", l.title AS "listingTitle"
          FROM conversations c
          JOIN listings l ON l.id = c.listing_id
          WHERE c.id = ${id}
          FOR UPDATE OF c
        `;
          if (!current) throw new NotFoundException('Conversation not found');
          const first = current.lastMessageAt === null;
          const fromBuyer = conversation.buyerId === userId;
          if (first && !fromBuyer)
            throw new ConflictException('Wait for the buyer to send a message.');

          // Keep cursor ordering stable even when two sends commit within one millisecond.
          const createdAt = new Date(
            Math.max(Date.now(), (current.lastMessageAt?.getTime() ?? 0) + 1),
          );
          const row = await tx.message.create({
            data: {
              id: createId('msg'),
              conversationId: id,
              senderId: userId,
              body,
              createdAt,
              ...(attachmentId && path
                ? { attachments: { create: { id: attachmentId, path, mimeType: IMAGE_MIME } } }
                : {}),
            },
            include: MESSAGE_INCLUDE,
          });
          await tx.conversation.update({ where: { id }, data: { lastMessageAt: createdAt } });

          if (fromBuyer) {
            const dayStart = utcDay(createdAt.getTime());
            const metricsId = dailyMetricsId(conversation.listingId, dayStart);
            await tx.listingMetricsDaily.upsert({
              where: { id: metricsId },
              create: {
                id: metricsId,
                listingId: conversation.listingId,
                date: new Date(dayStart),
                messages: 1,
              },
              update: { messages: { increment: 1 } },
            });
          }

          if (!this.gateway.bothConnected(id, conversation.buyerId, conversation.sellerId)) {
            await this.notifications.notify(
              fromBuyer ? conversation.sellerId : conversation.buyerId,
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
          return toMessage(row);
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
    return message;
  }

  async read(userId: string, id: string, through?: string) {
    await requireConversation(id, userId);
    const cursor =
      through && (await db.message.findFirst({ where: { id: through, conversationId: id } }));
    if (through && !cursor) throw new BadRequestException('Invalid message cursor.');
    const readAt = new Date();
    const messages = await db.message.updateManyAndReturn({
      where: {
        conversationId: id,
        senderId: { not: userId },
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
