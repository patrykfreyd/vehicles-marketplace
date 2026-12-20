import { NotFoundException } from '@nestjs/common';
import { db, type Prisma } from '@vehicles-marketplace/db';

export function conversationSeller(userId: string): Prisma.ConversationWhereInput {
  return {
    OR: [
      { sellerId: userId, listing: { dealerId: null } },
      { listing: { dealer: { staff: { some: { userId } } } } },
    ],
  };
}

export function conversationParticipant(userId: string): Prisma.ConversationWhereInput {
  return { OR: [{ buyerId: userId }, conversationSeller(userId)] };
}

export async function requireConversation(id: string, userId: string) {
  const conversation = await db.conversation.findFirst({
    where: { id, ...conversationParticipant(userId) },
  });
  if (!conversation) throw new NotFoundException('Conversation not found');
  return conversation;
}
