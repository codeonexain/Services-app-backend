import { prismaService } from './prisma.service';
import { SocketService } from './socket.service';
import { fcmService } from './fcm.service';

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

  // ...removed socket notification for message events...

      // Send push notification via FCM
      await this.sendPushNotification(notificationData.recipientId, notificationData.recipientType, {
        title: notification.title,
        message: notification.message,
        data: {
          notificationId: notification.id.toString(),
          type: notification.type,
          ...(notification.data && typeof notification.data === 'object' && notification.data !== null ? notification.data as Record<string, any> : {})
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
      console.log(`Getting notifications for userId: ${userId}, userType: ${userType}`);
      
      const notifications = await prismaService.getPrismaClient().notification.findMany({
        where: {
          recipientId: userId,
          recipientType: userType,
          status: { not: 'ARCHIVED' },
          type: { not: 'NEW_CONVERSATION' } // Exclude conversation creation notifications
        },
        select: {
          id: true,
          recipientId: true,
          recipientType: true,
          type: true,
          title: true,
          message: true,
          data: true,
          status: true,
          isPushed: true,
          createdAt: true
        },
        orderBy: { createdAt: 'desc' }
      });

      console.log(`Found ${notifications.length} notifications for userId: ${userId}, userType: ${userType}`);
      console.log('Notifications:', notifications.map(n => ({ id: n.id, recipientId: n.recipientId, recipientType: n.recipientType, type: n.type, title: n.title })));

      return notifications;
    } catch (error) {
      console.error('Error getting user notifications:', error);
      throw new Error('Failed to get notifications');
    }
  }

  // Debug method to check all notifications in database
  async getAllNotifications() {
    try {
      const allNotifications = await prismaService.getPrismaClient().notification.findMany({
        select: {
          id: true,
          recipientId: true,
          recipientType: true,
          type: true,
          title: true,
          message: true,
          status: true,
          createdAt: true
        },
        orderBy: { createdAt: 'desc' }
      });

      console.log('All notifications in database:', allNotifications);
      return allNotifications;
    } catch (error) {
      console.error('Error getting all notifications:', error);
      throw new Error('Failed to get all notifications');
    }
  }









  async dismissMessageNotificationsForConversation(
    conversationId: number,
    recipientId: number,
    recipientType: 'service_provider' | 'consumer'
  ) {
    const prisma = prismaService.getPrismaClient();
    const notifications = await prisma.notification.findMany({
      where: {
        recipientId,
        recipientType,
        type: 'NEW_MESSAGE',
        status: { not: 'ARCHIVED' },
      },
      select: { id: true, data: true },
    });

    const idsToRemove = notifications
      .filter((n) => {
        const data = n.data as Record<string, unknown> | null;
        const cid = data?.conversationId;
        return cid === conversationId || cid?.toString() === conversationId.toString();
      })
      .map((n) => n.id);

    if (idsToRemove.length === 0) {
      return 0;
    }

    const result = await prisma.notification.deleteMany({
      where: { id: { in: idsToRemove } },
    });

    return result.count;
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
      console.log(`createMessageNotification called: conversationId=${conversationId}, senderId=${senderId}, senderType=${senderType}`);
      
      // Get conversation details
      const conversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: { id: conversationId },
        include: {
          serviceProvider: { select: { id: true, name: true } },
          consumer: { select: { id: true, name: true } }
        }
      });

      if (!conversation || !conversation.serviceProvider || !conversation.consumer) {
        console.error('Conversation (or its SP/consumer) not found for ID:', conversationId);
        throw new Error('Conversation not found');
      }

      console.log('Conversation found:', {
        serviceProviderId: conversation.serviceProviderId,
        consumerId: conversation.consumerId,
        serviceProviderName: conversation.serviceProvider.name,
        consumerName: conversation.consumer.name
      });

      // Determine recipient (never notify the sender)
      const recipientId = senderType === 'service_provider' ? conversation.consumerId! : conversation.serviceProviderId!;
      const recipientType = senderType === 'service_provider' ? 'consumer' : 'service_provider';
      const senderName = senderType === 'service_provider' ? conversation.serviceProvider.name : conversation.consumer.name;

      if (recipientId === senderId) {
        console.log('Skipping message notification: recipient is the sender');
        return null;
      }

      console.log(`Creating notification: recipientId=${recipientId}, recipientType=${recipientType}, senderName=${senderName}`);

      // Create notification
      const notification = await this.createNotification({
        recipientId,
        recipientType,
        type: 'NEW_MESSAGE',
        title: `New message from ${senderName}`,
        message: messageContent.length > 100 ? messageContent.substring(0, 100) + '...' : messageContent,
        data: {
          conversationId,
          senderId,
          senderType,
          senderName,
          serviceProviderId: conversation.serviceProviderId,
          consumerId: conversation.consumerId,
          serviceProviderName: conversation.serviceProvider.name,
          consumerName: conversation.consumer.name,
          serviceType: 'Service Provider',
        }
      });

      console.log('Notification created successfully:', notification.id);
      return notification;
    } catch (error) {
      console.error('Error creating message notification:', error);
      throw new Error('Failed to create message notification');
    }
  }

  // Send push notification via FCM
  private async sendPushNotification(
    recipientId: number,
    recipientType: 'service_provider' | 'consumer',
    payload: { title: string; message: string; data?: any }
  ) {
    try {
      // Get user's FCM token
      let fcmToken: string | null = null;
      
      if (recipientType === 'service_provider') {
        const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findUnique({
          where: { id: recipientId },
          select: { fcmToken: true }
        });
        fcmToken = serviceProvider?.fcmToken || null;
      } else {
        const consumer = await prismaService.getPrismaClient().consumer.findUnique({
          where: { id: recipientId },
          select: { fcmToken: true }
        });
        fcmToken = consumer?.fcmToken || null;
      }

      // Send push notification if FCM token exists
      if (fcmToken) {
        const sendResult = await fcmService.sendToDeviceWithResult(fcmToken, {
          title: payload.title,
          body: payload.message,
          data: payload.data ? Object.fromEntries(
            Object.entries(payload.data).map(([key, value]) => [key, String(value)])
          ) : {}
        }, {
          priority: 'high',
          sound: 'default'
        });

        if (sendResult.success) {
          console.log(`Push notification sent successfully to ${recipientType} ${recipientId}`);
        } else {
          console.error(`Failed to send push notification to ${recipientType} ${recipientId}`);

          const shouldClearToken = sendResult.errorCode === 'messaging/registration-token-not-registered'
            || sendResult.errorCode === 'messaging/invalid-registration-token';

          if (shouldClearToken) {
            if (recipientType === 'service_provider') {
              await prismaService.getPrismaClient().serviceProvider.update({
                where: { id: recipientId },
                data: { fcmToken: null }
              });
            } else {
              await prismaService.getPrismaClient().consumer.update({
                where: { id: recipientId },
                data: { fcmToken: null }
              });
            }

            console.log(
              `Cleared invalid FCM token for ${recipientType} ${recipientId} due to ${sendResult.errorCode}`
            );
          }
        }
      } else {
        console.log(`No FCM token found for ${recipientType} ${recipientId}`);
      }
    } catch (error) {
      console.error('Error sending push notification:', error);
      // Don't throw error to avoid breaking the main notification flow
    }
  }

  // Create notification for new conversation (recipient only — not the initiator)
  async createConversationNotification(
    conversationId: number,
    serviceProviderId: number,
    consumerId: number,
    initiatedBy?: { type: 'service_provider' | 'consumer'; id: number }
  ) {
    try {
      const conversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: { id: conversationId },
        include: {
          serviceProvider: { select: { id: true, name: true } },
          consumer: { select: { id: true, name: true } }
        }
      });

      if (!conversation || !conversation.serviceProvider || !conversation.consumer) {
        throw new Error('Conversation not found');
      }

      const notifyProvider = !initiatedBy || initiatedBy.type === 'consumer';
      const notifyConsumer = initiatedBy?.type === 'service_provider';

      if (notifyProvider) {
        await this.createNotification({
          recipientId: serviceProviderId,
          recipientType: 'service_provider',
          type: 'NEW_CONVERSATION',
          title: `New conversation with ${conversation.consumer.name}`,
          message: `You have a new conversation request from ${conversation.consumer.name}`,
          data: {
            conversationId,
            consumerId,
            consumerName: conversation.consumer.name,
            serviceProviderId,
            initiatedBy: initiatedBy?.type ?? 'consumer',
          }
        });
      }

      if (notifyConsumer) {
        await this.createNotification({
          recipientId: consumerId,
          recipientType: 'consumer',
          type: 'NEW_CONVERSATION',
          title: `New conversation with ${conversation.serviceProvider.name}`,
          message: `${conversation.serviceProvider.name} started a conversation with you`,
          data: {
            conversationId,
            serviceProviderId,
            serviceProviderName: conversation.serviceProvider.name,
            consumerId,
            initiatedBy: initiatedBy?.type ?? 'service_provider',
          }
        });
      }
    } catch (error) {
      console.error('Error creating conversation notification:', error);
      throw new Error('Failed to create conversation notification');
    }
  }
}
