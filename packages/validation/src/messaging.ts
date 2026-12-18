import { z } from 'zod';
import { ConversationRoleSchema, OfferSchema, ViewingRequestSchema } from './arrangements';

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_MESSAGE_IMAGE_BYTES = 10 * 1024 * 1024;
export const MESSAGE_TEMPLATES = [
  'Is this still available?',
  'Can I arrange a viewing?',
  'Does it have full service history?',
] as const;

const id = z.string().min(1).max(128);
export const StartConversationSchema = z.object({ listingId: id });
export const MessageHistoryQuerySchema = z.object({ before: id.optional() });
export const SendMessageSchema = z.object({
  body: z.string().trim().max(MAX_MESSAGE_LENGTH).default(''),
});
export const MarkMessagesReadSchema = z.object({ through: id.optional() }).default({});
export const MessageSchema = z.object({
  id,
  conversationId: id,
  senderId: id,
  type: z.enum(['TEXT', 'SYSTEM', 'OFFER', 'VIEWING_REQUEST']),
  body: z.string(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  attachments: z.array(z.object({ id, mimeType: z.string() })),
  offer: OfferSchema.nullable().optional(),
  viewingRequest: ViewingRequestSchema.nullable().optional(),
  revision: z.number().int().nonnegative().optional(),
});
export const SentMessageSchema = MessageSchema.extend({
  safetyWarning: z.string().optional(),
});
export const OfferCreatedSchema = z.object({
  message: MessageSchema,
  withdrawn: z.array(MessageSchema),
});
export const ConversationSchema = z.object({
  id,
  listingId: id,
  listingTitle: z.string(),
  role: ConversationRoleSchema,
  participantName: z.string(),
  participantId: id.optional(),
  blocked: z.boolean().optional(),
  lastMessage: MessageSchema.nullable(),
  unreadCount: z.number().int().nonnegative(),
});
export const MessageHistorySchema = z.object({
  conversation: ConversationSchema,
  items: z.array(MessageSchema),
  nextCursor: id.optional(),
});
export const MessagesReadSchema = z.object({
  messageIds: z.array(id),
  readAt: z.iso.datetime(),
});
export const DraftReplySchema = z.object({ suggestedReply: z.string().max(MAX_MESSAGE_LENGTH) });

export type ConversationSummary = z.infer<typeof ConversationSchema>;
export type ConversationMessage = z.infer<typeof MessageSchema>;
export type MessagesRead = z.infer<typeof MessagesReadSchema>;

export interface ConversationServerEvents {
  'message:new': (message: ConversationMessage) => void;
  'message:updated': (message: ConversationMessage) => void;
  'message:read': (receipt: MessagesRead) => void;
  typing: () => void;
}

export interface ConversationClientEvents {
  typing: () => void;
}
