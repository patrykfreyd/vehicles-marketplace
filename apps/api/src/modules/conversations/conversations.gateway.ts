import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebSocketGateway, type OnGatewayInit } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { fromNodeHeaders } from 'better-auth/node';
import type { Env } from '@vehicles-marketplace/config';
import type {
  ConversationClientEvents,
  ConversationServerEvents,
} from '@vehicles-marketplace/validation';
import { buildCorsOrigins } from '../../common/security/cors';
import type { Auth } from '../auth/auth-instance';
import { AUTH } from '../auth/auth.tokens';
import { EMAIL_VERIFICATION_GRACE_PERIOD_MS } from '../auth/email-verification-deadline.guard';
import { requireUnblocked } from '../moderation/blocking';
import { requireConversation } from './conversation-access';

export type ConversationSocketData = { userId: string; expiresAt: number; participantId?: string };
type ChatNamespace = Namespace<
  ConversationClientEvents,
  ConversationServerEvents,
  never,
  ConversationSocketData
>;
type ChatSocket = Socket<
  ConversationClientEvents,
  ConversationServerEvents,
  never,
  ConversationSocketData
>;
const roomFor = (id: string) => `conversation:${id}`;

@WebSocketGateway({
  namespace: '/conversations',
  transports: ['websocket'],
  maxHttpBufferSize: 1024,
})
export class ConversationsGateway implements OnGatewayInit<ChatNamespace> {
  private namespace?: ChatNamespace;
  private readonly origins: string[];

  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    config: ConfigService<Env, true>,
  ) {
    this.origins = buildCorsOrigins({ APP_URL: config.get('APP_URL', { infer: true }) });
    this.origins.push(new URL(config.get('API_URL', { infer: true })).origin);
  }

  afterInit(namespace: ChatNamespace) {
    this.namespace = namespace;
    namespace.use((socket, next) => {
      void this.authorize(socket).then(
        () => next(),
        () => next(new Error('Conversation unavailable')),
      );
    });
    namespace.on('connection', (socket) => {
      // Socket.io middleware runs before the default adapter registers the socket.
      const room = roomFor(socket.handshake.query.conversationId as string);
      void socket.join(room);

      let lastTyping = 0;
      socket.on('typing', () => {
        const now = Date.now();
        if (now >= socket.data.expiresAt || now - lastTyping < 1000) return;
        lastTyping = now;
        socket.to(room).emit('typing');
      });

      const refresh = setInterval(() => {
        void this.authorize(socket).catch(() => socket.disconnect());
      }, 30_000);
      socket.once('disconnect', () => clearInterval(refresh));
    });
  }

  disconnectPair(first: string, second: string) {
    for (const socket of this.namespace?.sockets.values() ?? []) {
      const { userId, participantId } = socket.data;
      if (
        (userId === first && participantId === second) ||
        (userId === second && participantId === first)
      )
        socket.disconnect();
    }
  }

  disconnectUser(userId: string) {
    for (const socket of this.namespace?.sockets.values() ?? []) {
      if (socket.data.userId === userId) socket.disconnect();
    }
  }

  bothConnected(conversationId: string, buyerId: string, sellerId: string) {
    const namespace = this.namespace;
    const socketIds = namespace?.adapter.rooms.get(roomFor(conversationId));
    if (!namespace || !socketIds) return false;
    const users = new Set<string>();
    for (const id of socketIds) {
      const socket = namespace.sockets.get(id);
      if (socket?.connected && socket.data.expiresAt > Date.now()) users.add(socket.data.userId);
    }
    return users.has(buyerId) && users.has(sellerId);
  }

  emit<Event extends keyof ConversationServerEvents>(
    id: string,
    event: Event,
    ...args: Parameters<ConversationServerEvents[Event]>
  ) {
    // Filter expired sockets even between session refreshes.
    const namespace = this.namespace;
    if (!namespace) return;
    for (const socketId of namespace.adapter.rooms.get(roomFor(id)) ?? []) {
      const socket = namespace.sockets.get(socketId);
      if (socket && socket.data.expiresAt > Date.now()) socket.emit(event, ...args);
    }
  }

  private async authorize(socket: ChatSocket) {
    const { host, origin } = socket.handshake.headers;
    const { conversationId } = socket.handshake.query;
    const sameHost = origin && /^https?:\/\//.test(origin) && new URL(origin).host === host;
    if (
      (origin && !sameHost && !this.origins.includes(origin)) ||
      typeof conversationId !== 'string' ||
      !conversationId ||
      conversationId.length > 128
    ) {
      throw new Error('Invalid connection');
    }
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(socket.handshake.headers),
    });
    if (
      !session ||
      session.user.bannedAt ||
      (socket.data.userId && session.user.id !== socket.data.userId)
    )
      throw new Error('Invalid session');
    const expiresAt = Math.min(
      session.session.expiresAt.getTime(),
      session.user.emailVerified
        ? Infinity
        : session.user.createdAt.getTime() + EMAIL_VERIFICATION_GRACE_PERIOD_MS,
    );
    if (expiresAt <= Date.now()) throw new Error('Expired session');
    const conversation = await requireConversation(conversationId, session.user.id);
    await requireUnblocked(conversation.buyerId, conversation.sellerId);
    if (session.user.id !== conversation.buyerId && session.user.id !== conversation.sellerId)
      await requireUnblocked(conversation.buyerId, session.user.id);
    socket.data.userId = session.user.id;
    socket.data.participantId =
      conversation.buyerId === session.user.id ? conversation.sellerId : conversation.buyerId;
    socket.data.expiresAt = expiresAt;
  }
}
