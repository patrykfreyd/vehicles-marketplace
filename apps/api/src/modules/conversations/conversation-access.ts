import { NotFoundException } from '@nestjs/common';
import { db } from '@vehicles-marketplace/db';

export function conversationParticipant(userId: string) {
  return { OR: [{ buyerId: userId }, { sellerId: userId }] };
}

export async function requireConversation(id: string, userId: string) {
  const conversation = await db.conversation.findFirst({
    where: { id, ...conversationParticipant(userId) },
  });
  if (!conversation) throw new NotFoundException('Conversation not found');
  return conversation;
}
