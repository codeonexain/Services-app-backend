import { prismaService } from './prisma.service';
import { SocketService } from './socket.service';

export interface CreateNotificationData {
  recipientId: number;
  recipientType: 'service_provider' | 'consumer';
  type: 'NEW_MESSAGE' | 'NEW_CONVERSATION' | 'OFFER_RECEIVED' | 'OFFER_ACCEPTED' | 'OFFER_DECLINED' | 'PAYMENT_RECEIVED' | 'SUBSCRIPTION_EXPIRED' | 'SYSTEM_ANNOUNCEMENT';
  title: string;
  message: string;
  data?: any;
}

export class NotificationService {
  constructor(private socketService: SocketService) {}

  // Create and send a notification
  async createNotification(notificationData: CreateNotificationData) {
    try {
      // Create notification in database
      const notification = await prismaService.getPrismaClient().notification.create({
        data: {
          recipientId: notificationData.recipientId,
          recipientType: notificationData.recipientType,
          type: notificationData.type,
          title: notificationData.title,
          message: notificationData.message,
          data: notificationData.data || {}
        }
      });

      // Send real-time notification via socket
      this.socketService.sendNotification(notificationData.recipientId, notificationData.recipientType, {
        type: 'notification',
        notification: {
          id: notification.id,
          type: notification.type,
          title: notification.title,
          message: notification.message,
          data: notification.data,
          createdAt: notification.createdAt
        }
      });

      return notification;
    } catch (error) {
      console.error('Error creating notification:', error);
      throw new Error('Failed to create notification');
    }
  }

  // Get notifications for a user
  async getUserNotifications(userId: number, userType: 'service_provider' | 'consumer') {
    try {
      const notifications = await prismaService.getPrismaClient().notification.findMany({
        where: {
          recipientId: userId,
          recipientType: userType,
          status: { not: 'ARCHIVED' }
        },
        orderBy: { createdAt: 'desc' }
      });

      return notifications;
    } catch (error) {
      console.error('Error getting user notifications:', error);
      throw new Error('Failed to get notifications');
    }
  }









  // Delete notification
  async deleteNotification(notificationId: number, userId: number, userType: 'service_provider' | 'consumer') {
    try {
      const notification = await prismaService.getPrismaClient().notification.deleteMany({
        where: {
          id: notificationId,
          recipientId: userId,
          recipientType: userType
        }
      });

      return notification.count > 0;
    } catch (error) {
      console.error('Error deleting notification:', error);
      throw new Error('Failed to delete notification');
    }
  }

  // Create notification for new message
  async createMessageNotification(conversationId: number, senderId: number, senderType: 'service_provider' | 'consumer', messageContent: string) {
    try {
      // Get conversation details
      const conversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: { id: conversationId },
        include: {
          serviceProvider: { select: { id: true, name: true } },
          consumer: { select: { id: true, name: true } }
        }
      });

      if (!conversation) {
        throw new Error('Conversation not found');
      }

      // Determine recipient
      const recipientId = senderType === 'service_provider' ? conversation.consumerId : conversation.serviceProviderId;
      const recipientType = senderType === 'service_provider' ? 'consumer' : 'service_provider';
      const senderName = senderType === 'service_provider' ? conversation.serviceProvider.name : conversation.consumer.name;

      // Create notification
      return await this.createNotification({
        recipientId,
        recipientType,
        type: 'NEW_MESSAGE',
        title: `New message from ${senderName}`,
        message: messageContent.length > 100 ? messageContent.substring(0, 100) + '...' : messageContent,
        data: {
          conversationId,
          senderId,
          senderType,
          senderName
        }
      });
    } catch (error) {
      console.error('Error creating message notification:', error);
      throw new Error('Failed to create message notification');
    }
  }

  // Create notification for new conversation
  async createConversationNotification(conversationId: number, serviceProviderId: number, consumerId: number) {
    try {
      // Get conversation details
      const conversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: { id: conversationId },
        include: {
          serviceProvider: { select: { id: true, name: true } },
          consumer: { select: { id: true, name: true } }
        }
      });

      if (!conversation) {
        throw new Error('Conversation not found');
      }

      // Create notification for service provider
      await this.createNotification({
        recipientId: serviceProviderId,
        recipientType: 'service_provider',
        type: 'NEW_CONVERSATION',
        title: `New conversation with ${conversation.consumer.name}`,
        message: `You have a new conversation request from ${conversation.consumer.name}`,
        data: {
          conversationId,
          consumerId,
          consumerName: conversation.consumer.name
        }
      });

      // Create notification for consumer
      await this.createNotification({
        recipientId: consumerId,
        recipientType: 'consumer',
        type: 'NEW_CONVERSATION',
        title: `New conversation with ${conversation.serviceProvider.name}`,
        message: `You have started a conversation with ${conversation.serviceProvider.name}`,
        data: {
          conversationId,
          serviceProviderId,
          serviceProviderName: conversation.serviceProvider.name
        }
      });
    } catch (error) {
      console.error('Error creating conversation notification:', error);
      throw new Error('Failed to create conversation notification');
    }
  }
}
