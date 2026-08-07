import { Server as SocketIOServer } from 'socket.io';
import { Server as HTTPServer } from 'http';
import { prismaService } from './prisma.service';
import { verifyAccessToken, UserType } from '../utils/jwt';
import { getConversationIfParticipant } from '../utils/conversationAccess';

export const SUPPORT_AGENTS_ROOM = 'support_agents';

export interface SocketUser {
  userId: number;
  userType: UserType;
  socketId: string;
}

export class SocketService {
  private io: SocketIOServer;
  private connectedUsers: Map<string, SocketUser> = new Map();

  constructor(server: HTTPServer) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: ["https://hojaega.pk", "https://qa.hojaega.pk"],
        methods: ["GET", "POST"],
        credentials: true
      }
    });

    this.setupSocketHandlers();
  }

  private setupSocketHandlers() {
    this.io.on('connection', (socket) => {
      console.log(`User connected: ${socket.id}`);

      // Handle user authentication via JWT
      socket.on('authenticate', async (data: { token: string }) => {
        try {
          if (!data?.token) {
            socket.emit('auth_error', { message: 'Token is required' });
            return;
          }

          const payload = verifyAccessToken(data.token);

          if (payload.type === 'service_provider') {
            const user = await prismaService.getPrismaClient().serviceProvider.findUnique({
              where: { id: payload.sub },
            });
            if (!user) {
              socket.emit('auth_error', { message: 'Service provider not found' });
              return;
            }
          } else if (payload.type === 'consumer') {
            const user = await prismaService.getPrismaClient().consumer.findUnique({
              where: { id: payload.sub },
            });
            if (!user) {
              socket.emit('auth_error', { message: 'Consumer not found' });
              return;
            }
          } else {
            const agent = await prismaService.getPrismaClient().supportAgent.findUnique({
              where: { id: payload.sub },
            });
            if (!agent) {
              socket.emit('auth_error', { message: 'Support agent not found' });
              return;
            }
          }

          this.connectedUsers.set(socket.id, {
            userId: payload.sub,
            userType: payload.type,
            socketId: socket.id,
          });

          socket.join(`${payload.type}_${payload.sub}`);
          if (payload.type === 'support_agent') {
            socket.join(SUPPORT_AGENTS_ROOM);
          }

          socket.emit('authenticated', {
            success: true,
            userId: payload.sub,
            userType: payload.type,
            message: 'Successfully authenticated',
          });
          console.log(`User authenticated: ${payload.type} ${payload.sub}`);

          if (payload.type !== 'support_agent') {
            void this.broadcastPresenceToPartners(
              payload.sub,
              payload.type,
              'online',
              null
            );
          }
        } catch (error) {
          console.error('Authentication error:', error);
          socket.emit('auth_error', { message: 'Authentication failed' });
        }
      });

      // Handle joining conversation (must be a participant)
      socket.on('join_conversation', async (conversationId: number) => {
        const user = this.connectedUsers.get(socket.id);
        if (!user) {
          socket.emit('auth_error', { message: 'Authenticate before joining a conversation' });
          return;
        }

        const access = await getConversationIfParticipant(conversationId, {
          sub: user.userId,
          type: user.userType,
          email: '',
        });

        if (!access.ok) {
          socket.emit('auth_error', { message: access.message });
          return;
        }

        socket.join(`conversation_${conversationId}`);
        console.log(`User joined conversation: ${conversationId}`);
      });

      // Handle leaving conversation
      socket.on('leave_conversation', (conversationId: number) => {
        socket.leave(`conversation_${conversationId}`);
        console.log(`User left conversation: ${conversationId}`);
      });

      // Handle message sending
      socket.on('send_message', (data: { conversationId: number; content: string; senderType: string }) => {
        console.log(`Message received via socket:`, data);
        // Forward to conversation room
        socket.to(`conversation_${data.conversationId}`).emit('new_message', {
          type: 'new_message',
          message: {
            conversationId: data.conversationId,
            content: data.content,
            senderType: data.senderType,
            senderId: this.connectedUsers.get(socket.id)?.userId,
            createdAt: new Date().toISOString()
          }
        });
      });

      // Handle typing indicators
      socket.on('typing', (data: { conversationId: number; isTyping: boolean }) => {
        console.log(`User typing in conversation ${data.conversationId}: ${data.isTyping}`);
        const user = this.connectedUsers.get(socket.id);
        if (user) {
          socket.to(`conversation_${data.conversationId}`).emit('user_typing', {
            type: 'typing',
            conversationId: data.conversationId,
            userId: user.userId,
            userType: user.userType,
            isTyping: data.isTyping
          });
        }
      });

      // Handle typing stop
      socket.on('typing_stop', (data: { conversationId: number }) => {
        console.log(`User stopped typing in conversation ${data.conversationId}`);
        const user = this.connectedUsers.get(socket.id);
        if (user) {
          socket.to(`conversation_${data.conversationId}`).emit('user_typing', {
            type: 'typing_stop',
            conversationId: data.conversationId,
            userId: user.userId,
            userType: user.userType,
            isTyping: false
          });
        }
      });

      // Handle joining user room (own room only)
      socket.on('join_user_room', () => {
        const user = this.connectedUsers.get(socket.id);
        if (!user) {
          socket.emit('auth_error', { message: 'Authenticate before joining a room' });
          return;
        }
        const roomName = `${user.userType}_${user.userId}`;
        socket.join(roomName);
        console.log(`User ${socket.id} joined user room: ${roomName}`);
      });

      // Handle disconnect
      socket.on('disconnect', () => {
        const user = this.connectedUsers.get(socket.id);
        this.connectedUsers.delete(socket.id);
        console.log(`User disconnected: ${socket.id}`);

        if (
          user &&
          user.userType !== 'support_agent' &&
          !this.isUserOnline(user.userId, user.userType)
        ) {
          const lastSeenAt = new Date();
          void this.persistLastSeenAt(user.userId, user.userType, lastSeenAt);
          void this.broadcastPresenceToPartners(
            user.userId,
            user.userType,
            'offline',
            lastSeenAt
          );
        }
      });
    });
  }

  // Send message to specific conversation
  public sendMessageToConversation(conversationId: number, message: any) {
    this.io.to(`conversation_${conversationId}`).emit('new_message', message);
  }

  // Send message to specific user
  public sendMessageToUser(userId: number, userType: UserType, message: any) {
    this.io.to(`${userType}_${userId}`).emit('new_message', message);
  }

  // Send notification to user
  public sendNotification(userId: number, userType: UserType, notification: any) {
    this.io.to(`${userType}_${userId}`).emit('notification', notification);
  }

  // Broadcast a support-conversation update to every connected support agent
  // (shared inbox — no single owning agent until one replies).
  public sendToSupportAgents(event: string, payload: Record<string, unknown>) {
    this.io.to(SUPPORT_AGENTS_ROOM).emit(event, { type: event, ...payload });
  }

  // Update chat list row (latest message preview, title, per-conversation unread)
  public sendConversationUpdated(
    userId: number,
    userType: UserType,
    payload: {
      conversationId: number;
      lastMessageAt: string;
      lastMessage: Record<string, unknown>;
      title: string;
      unreadCount: number;
      totalUnreadCount: number;
    }
  ) {
    this.io.to(`${userType}_${userId}`).emit('conversation_updated', {
      type: 'conversation_updated',
      ...payload,
    });
  }

  // Update dashboard badge total unread count
  public sendUnreadCountUpdated(
    userId: number,
    userType: UserType,
    payload: {
      totalUnreadCount: number;
      conversationId?: number;
      unreadCount?: number;
    }
  ) {
    this.io.to(`${userType}_${userId}`).emit('unread_count_updated', {
      type: 'unread_count_updated',
      ...payload,
    });
  }

  public sendMessageUpdatedToConversation(conversationId: number, message: Record<string, unknown>) {
    this.io.to(`conversation_${conversationId}`).emit('message_updated', {
      type: 'message_updated',
      message,
    });
  }

  public sendMessageDeletedToConversation(
    conversationId: number,
    payload: {
      messageId: number;
      conversationId: number;
      scope: 'for_me' | 'for_all';
      deletedByUserId: number;
      deletedByUserType: string;
    }
  ) {
    this.io.to(`conversation_${conversationId}`).emit('message_deleted', {
      type: 'message_deleted',
      ...payload,
    });
  }

  // Broadcast read receipts to everyone in the conversation room
  public sendMessagesReadToConversation(
    conversationId: number,
    readByUserId: number,
    readByUserType: UserType,
    count: number
  ) {
    this.io.to(`conversation_${conversationId}`).emit('messages_read', {
      type: 'messages_read',
      conversationId,
      readByUserId,
      readByUserType,
      count,
    });
  }

  // True when the user has joined the conversation socket room (actively viewing chat)
  public isUserInConversationRoom(
    userId: number,
    userType: UserType,
    conversationId: number
  ): boolean {
    const room = this.io.sockets.adapter.rooms.get(`conversation_${conversationId}`);
    if (!room) return false;

    for (const socketId of room) {
      const user = this.connectedUsers.get(socketId);
      if (user && user.userId === userId && user.userType === userType) {
        return true;
      }
    }
    return false;
  }

  public async getLastSeenAt(
    userId: number,
    userType: 'service_provider' | 'consumer'
  ): Promise<Date | null> {
    const prisma = prismaService.getPrismaClient();
    if (userType === 'service_provider') {
      const user = await prisma.serviceProvider.findUnique({
        where: { id: userId },
        select: { lastSeenAt: true },
      });
      return user?.lastSeenAt ?? null;
    }
    const user = await prisma.consumer.findUnique({
      where: { id: userId },
      select: { lastSeenAt: true },
    });
    return user?.lastSeenAt ?? null;
  }

  private async persistLastSeenAt(
    userId: number,
    userType: 'service_provider' | 'consumer',
    lastSeenAt: Date
  ) {
    const prisma = prismaService.getPrismaClient();
    if (userType === 'service_provider') {
      await prisma.serviceProvider.update({
        where: { id: userId },
        data: { lastSeenAt },
      });
      return;
    }
    await prisma.consumer.update({
      where: { id: userId },
      data: { lastSeenAt },
    });
  }

  private async getConversationPartners(
    userId: number,
    userType: 'service_provider' | 'consumer'
  ): Promise<Array<{ userId: number; userType: 'service_provider' | 'consumer' }>> {
    const prisma = prismaService.getPrismaClient();
    const partnerMap = new Map<string, { userId: number; userType: 'service_provider' | 'consumer' }>();

    if (userType === 'consumer') {
      const conversations = await prisma.conversation.findMany({
        // SP_CONSUMER conversations always have a serviceProviderId; SUPPORT
        // conversations never set consumerId, so this filter excludes them.
        where: { consumerId: userId, serviceProviderId: { not: null } },
        select: { serviceProviderId: true },
      });
      for (const conversation of conversations) {
        const key = `service_provider:${conversation.serviceProviderId}`;
        partnerMap.set(key, {
          userId: conversation.serviceProviderId!,
          userType: 'service_provider',
        });
      }
    } else {
      const conversations = await prisma.conversation.findMany({
        where: { serviceProviderId: userId, consumerId: { not: null } },
        select: { consumerId: true },
      });
      for (const conversation of conversations) {
        const key = `consumer:${conversation.consumerId}`;
        partnerMap.set(key, {
          userId: conversation.consumerId!,
          userType: 'consumer',
        });
      }
    }

    return Array.from(partnerMap.values());
  }

  private async broadcastPresenceToPartners(
    userId: number,
    userType: 'service_provider' | 'consumer',
    status: 'online' | 'offline',
    lastSeenAt: Date | null
  ) {
    try {
      const partners = await this.getConversationPartners(userId, userType);
      const payload = {
        type: 'user_presence',
        userId,
        userType,
        status,
        lastSeenAt: lastSeenAt?.toISOString() ?? null,
      };

      for (const partner of partners) {
        this.io
          .to(`${partner.userType}_${partner.userId}`)
          .emit('user_presence', payload);
      }
    } catch (error) {
      console.error('Error broadcasting user presence:', error);
    }
  }

  // Check if user is online
  public isUserOnline(userId: number, userType: 'service_provider' | 'consumer'): boolean {
    for (const user of this.connectedUsers.values()) {
      if (user.userId === userId && user.userType === userType) {
        return true;
      }
    }
    return false;
  }

  // Get all online users
  public getOnlineUsers(): SocketUser[] {
    return Array.from(this.connectedUsers.values());
  }

  // Get socket instance
  public getIO(): SocketIOServer {
    return this.io;
  }
}
