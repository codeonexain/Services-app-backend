import { prismaService } from '../services/prisma.service';
import type { AuthUser } from '../middleware/auth';

export async function getConversationIfParticipant(
  conversationId: number,
  auth: AuthUser,
) {
  const conversation = await prismaService.getPrismaClient().conversation.findUnique({
    where: { id: conversationId },
  });

  if (!conversation) {
    return { ok: false as const, status: 404, message: 'Conversation not found' };
  }

  const isParticipant =
    (auth.type === 'consumer' && conversation.consumerId === auth.sub) ||
    (auth.type === 'service_provider' && conversation.serviceProviderId === auth.sub) ||
    (auth.type === 'support_agent' && conversation.type === 'SUPPORT') ||
    (conversation.type === 'SUPPORT' &&
      conversation.requesterId === auth.sub &&
      conversation.requesterType === auth.type);

  if (!isParticipant) {
    return { ok: false as const, status: 403, message: 'You are not a participant in this conversation' };
  }

  return { ok: true as const, conversation };
}

export function authMatchesUser(auth: AuthUser, userType: string, userId: number): boolean {
  return auth.type === userType && auth.sub === userId;
}
