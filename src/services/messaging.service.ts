import { prismaService } from './prisma.service';
import { SocketService } from './socket.service';
import { NotificationService } from './notification.service';
import { logError } from '../utils/logger';
import { UserType } from '../utils/jwt';

export interface CreateMessageData {
  conversationId: number;
  senderId: number;
  senderType: UserType;
  messageType: 'OFFER' | 'ACCEPT' | 'DECLINE' | 'CHARGE' | 'PAYMENT' | 'GENERAL' | 'SYSTEM';
  content: string;
  metadata?: any;
  replyToMessageId?: number;
}

/// The user who opened a SUPPORT conversation is either a consumer or a
/// service provider — never a support_agent (a requester can't request
/// support from itself).
type RequesterType = 'consumer' | 'service_provider';

const messageSelect = {
  id: true,
  conversationId: true,
  senderId: true,
  senderType: true,
  messageType: true,
  content: true,
  isRead: true,
  replyToMessageId: true,
  editedAt: true,
  deletedForAll: true,
  createdAt: true,
  metadata: true,
  replyTo: {
    select: {
      id: true,
      senderId: true,
      senderType: true,
      content: true,
      deletedForAll: true,
    },
  },
} as const;

export interface CreateConversationData {
  serviceProviderId: number;
  consumerId: number;
  initiatedBy?: { type: 'service_provider' | 'consumer'; id: number };
}

export class MessagingService {
  private notificationService: NotificationService | null = null;

  constructor(private socketService: SocketService) {}

  // Set notification service (called from main app)
  setNotificationService(notificationService: NotificationService) {
    this.notificationService = notificationService;
  }

  // Create a new conversation between service provider and consumer
  async createConversation(data: CreateConversationData) {
    try {
      // Check if conversation already exists
      const existingConversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: {
          serviceProviderId_consumerId: {
            serviceProviderId: data.serviceProviderId,
            consumerId: data.consumerId
          }
        }
      });

      if (existingConversation) {
        return existingConversation;
      }

      // Create new conversation
      const conversation = await prismaService.getPrismaClient().conversation.create({
        data: {
          serviceProviderId: data.serviceProviderId,
          consumerId: data.consumerId
        },
        include: {
          serviceProvider: {
            select: { id: true, name: true, city: true, skillset: true }
          },
          consumer: {
            select: { id: true, name: true, city: true }
          }
        }
      });

      // Create notifications for new conversation
      if (this.notificationService) {
        try {
          await this.notificationService.createConversationNotification(
            conversation.id,
            data.serviceProviderId,
            data.consumerId,
            data.initiatedBy
          );
        } catch (error) {
          console.error('Error creating conversation notification:', error);
          // Don't fail the conversation creation if notification fails
        }
      }

      return conversation;
    } catch (error: unknown) {
      logError('messaging.createConversation', error, {
        serviceProviderId: data.serviceProviderId,
        consumerId: data.consumerId,
      });
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Failed to create conversation: ${message}`);
    }
  }

  // Get the requester's single open SUPPORT conversation, creating one if needed.
  async getOrCreateSupportConversation(requesterId: number, requesterType: RequesterType) {
    const prisma = prismaService.getPrismaClient();

    const existing = await prisma.conversation.findFirst({
      where: { type: 'SUPPORT', requesterId, requesterType, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) return existing;

    return prisma.conversation.create({
      data: { type: 'SUPPORT', requesterId, requesterType },
    });
  }

  private async getRequesterName(requesterId: number, requesterType: RequesterType): Promise<string> {
    const prisma = prismaService.getPrismaClient();
    if (requesterType === 'consumer') {
      const consumer = await prisma.consumer.findUnique({
        where: { id: requesterId },
        select: { name: true },
      });
      return consumer?.name ?? 'Unknown user';
    }
    const sp = await prisma.serviceProvider.findUnique({
      where: { id: requesterId },
      select: { name: true },
    });
    return sp?.name ?? 'Unknown user';
  }

  private async getSupportUnreadCount(conversationId: number, unreadFrom: UserType): Promise<number> {
    return prismaService.getPrismaClient().message.count({
      where: { conversationId, isRead: false, senderType: unreadFrom },
    });
  }

  // Send a message
  async sendMessage(data: CreateMessageData) {
    try {
      // Verify conversation exists
      const conversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: { id: data.conversationId }
      });

      if (!conversation) {
        throw new Error('Conversation not found');
      }

      if (data.replyToMessageId) {
        const replyTarget = await prismaService.getPrismaClient().message.findFirst({
          where: {
            id: data.replyToMessageId,
            conversationId: data.conversationId,
            deletedForAll: false,
          },
        });
        if (!replyTarget) {
          throw new Error('Reply target message not found');
        }
      }

      const message = await prismaService.getPrismaClient().message.create({
        data: {
          conversationId: data.conversationId,
          senderId: data.senderId,
          senderType: data.senderType,
          messageType: data.messageType,
          content: data.content,
          metadata: data.metadata || {},
          replyToMessageId: data.replyToMessageId ?? null,
        },
        select: messageSelect,
      });

      // Update conversation last message time
      await prismaService.getPrismaClient().conversation.update({
        where: { id: data.conversationId },
        data: { lastMessageAt: new Date() }
      });

      const formattedMessage = this.formatMessageForClient(message);
      const lastMessageAt = new Date().toISOString();
      const lastMessage = { ...formattedMessage, messageType: data.messageType };

      // Send real-time message via socket
      this.socketService.sendMessageToConversation(data.conversationId, {
        type: 'new_message',
        message: lastMessage,
      });

      if (conversation.type === 'SUPPORT') {
        await this.emitSupportConversationUpdate(
          conversation,
          lastMessage,
          lastMessageAt,
          data.senderId,
          data.senderType
        );
      } else {
        const otherUserId = data.senderType === 'service_provider'
          ? conversation.consumerId!
          : conversation.serviceProviderId!;
        const otherUserType: RequesterType =
          data.senderType === 'service_provider' ? 'consumer' : 'service_provider';

        const conversationDetails = await prismaService.getPrismaClient().conversation.findUnique({
          where: { id: data.conversationId },
          include: {
            serviceProvider: { select: { id: true, name: true } },
            consumer: { select: { id: true, name: true } },
          },
        });

        if (conversationDetails?.serviceProvider && conversationDetails?.consumer) {
          await this.emitConversationListUpdates(
            data.conversationId,
            { serviceProvider: conversationDetails.serviceProvider, consumer: conversationDetails.consumer },
            lastMessage,
            lastMessageAt,
            data.senderId,
            data.senderType as RequesterType,
            otherUserId,
            otherUserType
          );
        }

        const recipientInChat = this.socketService.isUserInConversationRoom(
          otherUserId,
          otherUserType,
          data.conversationId
        );

        // FCM + DB only when recipient is not in the active chat (no duplicate socket notification)
        if (this.notificationService && !recipientInChat) {
          try {
            await this.notificationService.createMessageNotification(
              data.conversationId,
              data.senderId,
              data.senderType as RequesterType,
              data.content
            );
          } catch (error) {
            logError('messaging.messageNotification', error, {
              conversationId: data.conversationId,
              senderId: data.senderId,
            });
          }
        }
      }

      return formattedMessage;
    } catch (error) {
      console.error('Error sending message:', error);
      throw new Error('Failed to send message');
    }
  }

  private async emitSupportConversationUpdate(
    conversation: { id: number; requesterId: number | null; requesterType: string | null },
    lastMessage: Record<string, unknown>,
    lastMessageAt: string,
    senderId: number,
    senderType: UserType
  ) {
    const requesterId = conversation.requesterId;
    const requesterType = conversation.requesterType as RequesterType | null;
    if (requesterId === null || !requesterType) return;

    if (senderType === 'support_agent') {
      const unreadCount = await this.getSupportUnreadCount(conversation.id, 'support_agent');
      this.socketService.sendConversationUpdated(requesterId, requesterType, {
        conversationId: conversation.id,
        lastMessageAt,
        lastMessage,
        title: 'Hojaega Support',
        unreadCount,
        totalUnreadCount: unreadCount,
      });
      this.socketService.sendUnreadCountUpdated(requesterId, requesterType, {
        totalUnreadCount: unreadCount,
        conversationId: conversation.id,
        unreadCount,
      });

      // DB + FCM notification (skipped for SP<->consumer's createMessageNotification,
      // which assumes a serviceProvider+consumer pair that SUPPORT conversations
      // don't have — this is the support-specific equivalent).
      const recipientInChat = this.socketService.isUserInConversationRoom(
        requesterId,
        requesterType,
        conversation.id
      );
      if (this.notificationService && !recipientInChat) {
        const content = String(lastMessage.content ?? '');
        try {
          await this.notificationService.createNotification({
            recipientId: requesterId,
            recipientType: requesterType,
            type: 'NEW_MESSAGE',
            title: 'New message from Hojaega Support',
            message: content.length > 100 ? `${content.substring(0, 100)}...` : content,
            data: {
              conversationId: conversation.id,
              senderId,
              senderType,
              isSupportConversation: true,
            },
          });
        } catch (error) {
          logError('messaging.supportMessageNotification', error, { conversationId: conversation.id });
        }
      }
    } else {
      const requesterName = await this.getRequesterName(requesterId, requesterType);
      this.socketService.sendToSupportAgents('conversation_updated', {
        conversationId: conversation.id,
        lastMessageAt,
        lastMessage,
        title: requesterName,
        requesterId,
        requesterType,
      });
    }
  }

  // Send offer message
  async sendOffer(conversationId: number, senderId: number, senderType: 'service_provider' | 'consumer', offerData: {
    amount: number;
    description: string;
    validityHours?: number;
  }) {
    const content = `Offer: ${offerData.description} - $${offerData.amount}`;
    const metadata = {
      amount: offerData.amount,
      description: offerData.description,
      validityHours: offerData.validityHours || 24,
      offerExpiresAt: new Date(Date.now() + (offerData.validityHours || 24) * 60 * 60 * 1000)
    };

    return this.sendMessage({
      conversationId,
      senderId,
      senderType,
      messageType: 'OFFER',
      content,
      metadata
    });
  }

  // Send charge message
  async sendCharge(conversationId: number, senderId: number, senderType: 'service_provider' | 'consumer', chargeData: {
    amount: number;
    description: string;
    breakdown?: string[];
  }) {
    const content = `Charge: ${chargeData.description} - $${chargeData.amount}`;
    const metadata = {
      amount: chargeData.amount,
      description: chargeData.description,
      breakdown: chargeData.breakdown || [],
      timestamp: new Date()
    };

    return this.sendMessage({
      conversationId,
      senderId,
      senderType,
      messageType: 'CHARGE',
      content,
      metadata
    });
  }

  // Send payment message
  async sendPayment(conversationId: number, senderId: number, senderType: 'service_provider' | 'consumer', paymentData: {
    amount: number;
    method: string;
    transactionId?: string;
  }) {
    const content = `Payment: $${paymentData.amount} via ${paymentData.method}`;
    const metadata = {
      amount: paymentData.amount,
      method: paymentData.method,
      transactionId: paymentData.transactionId,
      timestamp: new Date()
    };

    return this.sendMessage({
      conversationId,
      senderId,
      senderType,
      messageType: 'PAYMENT',
      content,
      metadata
    });
  }

  // Accept offer
  async acceptOffer(conversationId: number, senderId: number, senderType: 'service_provider' | 'consumer', offerMessageId: number) {
    const content = 'Offer accepted';
    const metadata = {
      acceptedOfferId: offerMessageId,
      acceptedAt: new Date()
    };

    return this.sendMessage({
      conversationId,
      senderId,
      senderType,
      messageType: 'ACCEPT',
      content,
      metadata
    });
  }

  // Decline offer
  async declineOffer(conversationId: number, senderId: number, senderType: 'service_provider' | 'consumer', offerMessageId: number, reason?: string) {
    const content = reason ? `Offer declined: ${reason}` : 'Offer declined';
    const metadata = {
      declinedOfferId: offerMessageId,
      declinedAt: new Date(),
      reason: reason || null
    };

    return this.sendMessage({
      conversationId,
      senderId,
      senderType,
      messageType: 'DECLINE',
      content,
      metadata
    });
  }

  // Latest chunk first (beforeId = load older). Returns chronological order.
  async getConversationMessages(
    conversationId: number,
    viewerId: number,
    viewerType: UserType,
    limit: number = 50,
    beforeId?: number
  ) {
    try {
      const messages = await prismaService.getPrismaClient().message.findMany({
        where: {
          conversationId,
          deletedForAll: false,
          hiddenFor: {
            none: {
              userId: viewerId,
              userType: viewerType,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        ...(beforeId !== undefined
          ? { cursor: { id: beforeId }, skip: 1 }
          : {}),
        select: messageSelect,
      });

      const chronological = messages.reverse().map((msg) => this.formatMessageForClient(msg));

      return {
        messages: chronological,
        hasMore: messages.length === limit,
      };
    } catch (error) {
      console.error('Error getting conversation messages:', error);
      throw new Error('Failed to get conversation messages');
    }
  }

  async editMessage(
    messageId: number,
    userId: number,
    userType: UserType,
    content: string
  ) {
    const trimmed = content.trim();
    if (!trimmed) {
      throw new Error('Message content is required');
    }

    const existing = await prismaService.getPrismaClient().message.findUnique({
      where: { id: messageId },
    });

    if (!existing || existing.deletedForAll) {
      throw new Error('Message not found');
    }
    if (existing.senderId !== userId || existing.senderType !== userType) {
      throw new Error('You can only edit your own messages');
    }

    const updated = await prismaService.getPrismaClient().message.update({
      where: { id: messageId },
      data: {
        content: trimmed,
        editedAt: new Date(),
      },
      select: messageSelect,
    });

    const formatted = this.formatMessageForClient(updated);
    this.socketService.sendMessageUpdatedToConversation(existing.conversationId, formatted);
    return formatted;
  }

  async deleteMessage(
    messageId: number,
    userId: number,
    userType: UserType,
    scope: 'for_me' | 'for_all'
  ) {
    const existing = await prismaService.getPrismaClient().message.findUnique({
      where: { id: messageId },
    });

    if (!existing) {
      throw new Error('Message not found');
    }

    if (scope === 'for_all') {
      if (existing.senderId !== userId || existing.senderType !== userType) {
        throw new Error('You can only delete your own messages for everyone');
      }

      await prismaService.getPrismaClient().message.update({
        where: { id: messageId },
        data: {
          deletedForAll: true,
          content: 'This message was deleted',
        },
      });
    } else {
      await prismaService.getPrismaClient().messageHidden.upsert({
        where: {
          messageId_userId_userType: {
            messageId,
            userId,
            userType,
          },
        },
        create: { messageId, userId, userType },
        update: {},
      });
    }

    this.socketService.sendMessageDeletedToConversation(existing.conversationId, {
      messageId,
      conversationId: existing.conversationId,
      scope,
      deletedByUserId: userId,
      deletedByUserType: userType,
    });

    return { success: true, messageId, scope };
  }

  private formatMessageForClient(message: {
    id: number;
    conversationId: number;
    senderId: number;
    senderType: string;
    messageType: string;
    content: string;
    isRead: boolean;
    replyToMessageId: number | null;
    editedAt: Date | null;
    deletedForAll: boolean;
    createdAt: Date;
    metadata?: unknown;
    replyTo?: {
      id: number;
      senderId: number;
      senderType: string;
      content: string;
      deletedForAll: boolean;
    } | null;
  }) {
    return {
      ...message,
      editedAt: message.editedAt?.toISOString() ?? null,
      createdAt: message.createdAt.toISOString(),
      replyTo: message.replyTo
        ? {
            ...message.replyTo,
            content: message.replyTo.deletedForAll
              ? 'This message was deleted'
              : message.replyTo.content,
          }
        : null,
    };
  }

  // Get user conversations
  async getUserConversations(userId: number, userType: UserType) {
    try {
      if (userType === 'support_agent') {
        return this.getSupportConversationsForAgent();
      }

      const conversations = await prismaService.getPrismaClient().conversation.findMany({
        where: userType === 'service_provider'
          ? { serviceProviderId: userId }
          : { consumerId: userId },
        include: {
          serviceProvider: { select: { id: true, name: true, city: true, skillset: true, profilePicPath: true } },
          consumer: { select: { id: true, name: true, city: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              conversationId: true,
              senderId: true,
              senderType: true,
              content: true,
              isRead: true,
              createdAt: true
            }
          }
        },
        orderBy: { lastMessageAt: 'desc' }
      });

      return conversations;
    } catch (error) {
      console.error('Error getting user conversations:', error);
      throw new Error('Failed to get user conversations');
    }
  }

  // Shared inbox: every open SUPPORT conversation, for any signed-in agent.
  private async getSupportConversationsForAgent() {
    const conversations = await prismaService.getPrismaClient().conversation.findMany({
      where: { type: 'SUPPORT' },
      include: {
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            senderType: true,
            content: true,
            isRead: true,
            createdAt: true,
          },
        },
      },
      orderBy: { lastMessageAt: 'desc' },
    });

    return Promise.all(
      conversations.map(async (conversation) => ({
        ...conversation,
        requesterName: conversation.requesterId && conversation.requesterType
          ? await this.getRequesterName(conversation.requesterId, conversation.requesterType as RequesterType)
          : 'Unknown user',
      }))
    );
  }

  // Mark messages as read
  async markMessagesAsRead(conversationId: number, userId: number, userType: UserType) {
    try {
      const result = await prismaService.getPrismaClient().message.updateMany({
        where: {
          conversationId,
          senderId: { not: userId },
          isRead: false
        },
        data: { isRead: true }
      });

      if (result.count > 0) {
        this.socketService.sendMessagesReadToConversation(
          conversationId,
          userId,
          userType,
          result.count
        );

        if (userType !== 'support_agent') {
          await this.emitUnreadCountUpdate(userId, userType, conversationId);
          await this.emitConversationReadUpdate(conversationId, userId, userType);
        }

        if (this.notificationService && userType !== 'support_agent') {
          try {
            await this.notificationService.dismissMessageNotificationsForConversation(
              conversationId,
              userId,
              userType
            );
          } catch (error) {
            logError('messaging.dismissNotifications', error, { conversationId });
          }
        }
      }

      return { success: true, count: result.count };
    } catch (error) {
      console.error('Error marking messages as read:', error);
      throw new Error('Failed to mark messages as read');
    }
  }

  async getConversationUnreadCount(
    conversationId: number,
    userType: 'service_provider' | 'consumer'
  ): Promise<number> {
    const otherSenderType = userType === 'service_provider' ? 'consumer' : 'service_provider';
    return prismaService.getPrismaClient().message.count({
      where: {
        conversationId,
        isRead: false,
        senderType: otherSenderType,
      },
    });
  }

  async getTotalUnreadCount(
    userId: number,
    userType: 'service_provider' | 'consumer'
  ): Promise<number> {
    const otherSenderType = userType === 'service_provider' ? 'consumer' : 'service_provider';
    const conversationWhere =
      userType === 'service_provider'
        ? { serviceProviderId: userId }
        : { consumerId: userId };

    const conversations = await prismaService.getPrismaClient().conversation.findMany({
      where: conversationWhere,
      select: { id: true },
    });

    if (conversations.length === 0) {
      return 0;
    }

    return prismaService.getPrismaClient().message.count({
      where: {
        conversationId: { in: conversations.map((c) => c.id) },
        isRead: false,
        senderType: otherSenderType,
      },
    });
  }

  private async emitConversationReadUpdate(
    conversationId: number,
    userId: number,
    userType: 'service_provider' | 'consumer'
  ) {
    const conversation = await prismaService.getPrismaClient().conversation.findUnique({
      where: { id: conversationId },
      include: {
        serviceProvider: { select: { id: true, name: true } },
        consumer: { select: { id: true, name: true } },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            senderType: true,
            content: true,
            isRead: true,
            createdAt: true,
            messageType: true,
          },
        },
      },
    });

    if (!conversation || !conversation.serviceProvider || !conversation.consumer) {
      // Not a SP<->consumer conversation (e.g. SUPPORT) — no chat-list row to refresh here.
      return;
    }

    const unreadCount = await this.getConversationUnreadCount(conversationId, userType);
    const totalUnreadCount = await this.getTotalUnreadCount(userId, userType);
    const title =
      userType === 'service_provider'
        ? conversation.consumer.name
        : conversation.serviceProvider.name;
    const lastMessage = conversation.messages[0] ?? {};

    this.socketService.sendConversationUpdated(userId, userType, {
      conversationId,
      lastMessageAt: (conversation.lastMessageAt ?? new Date()).toISOString(),
      lastMessage,
      title,
      unreadCount,
      totalUnreadCount,
    });
  }

  private async emitUnreadCountUpdate(
    userId: number,
    userType: 'service_provider' | 'consumer',
    conversationId?: number
  ) {
    const totalUnreadCount = await this.getTotalUnreadCount(userId, userType);

    if (conversationId !== undefined) {
      const unreadCount = await this.getConversationUnreadCount(conversationId, userType);
      this.socketService.sendUnreadCountUpdated(userId, userType, {
        totalUnreadCount,
        conversationId,
        unreadCount,
      });
      return;
    }

    this.socketService.sendUnreadCountUpdated(userId, userType, {
      totalUnreadCount,
    });
  }

  private async emitConversationListUpdates(
    conversationId: number,
    conversation: {
      serviceProvider: { id: number; name: string };
      consumer: { id: number; name: string };
    },
    lastMessage: Record<string, unknown>,
    lastMessageAt: string,
    senderId: number,
    senderType: 'service_provider' | 'consumer',
    recipientId: number,
    recipientType: 'service_provider' | 'consumer'
  ) {
    const recipientUnreadCount = await this.getConversationUnreadCount(conversationId, recipientType);
    const recipientTotalUnread = await this.getTotalUnreadCount(recipientId, recipientType);
    const senderUnreadCount = await this.getConversationUnreadCount(conversationId, senderType);
    const senderTotalUnread = await this.getTotalUnreadCount(senderId, senderType);

    const recipientTitle =
      senderType === 'service_provider'
        ? conversation.serviceProvider.name
        : conversation.consumer.name;
    const senderTitle =
      senderType === 'service_provider'
        ? conversation.consumer.name
        : conversation.serviceProvider.name;

    this.socketService.sendConversationUpdated(recipientId, recipientType, {
      conversationId,
      lastMessageAt,
      lastMessage,
      title: recipientTitle,
      unreadCount: recipientUnreadCount,
      totalUnreadCount: recipientTotalUnread,
    });

    this.socketService.sendUnreadCountUpdated(recipientId, recipientType, {
      totalUnreadCount: recipientTotalUnread,
      conversationId,
      unreadCount: recipientUnreadCount,
    });

    if (senderId !== recipientId) {
      this.socketService.sendConversationUpdated(senderId, senderType, {
        conversationId,
        lastMessageAt,
        lastMessage,
        title: senderTitle,
        unreadCount: senderUnreadCount,
        totalUnreadCount: senderTotalUnread,
      });
    }
  }
}