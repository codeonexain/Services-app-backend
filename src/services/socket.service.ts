import { Server as SocketIOServer } from 'socket.io';
import { Server as HTTPServer } from 'http';
import { prismaService } from './prisma.service';
import { verifyAccessToken } from '../utils/jwt';
import { getConversationIfParticipant } from '../utils/conversationAccess';

export interface SocketUser {
  userId: number;
  userType: 'service_provider' | 'consumer';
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
          } else {
            const user = await prismaService.getPrismaClient().consumer.findUnique({
              where: { id: payload.sub },
            });
            if (!user) {
              socket.emit('auth_error', { message: 'Consumer not found' });
              return;
            }
          }

          this.connectedUsers.set(socket.id, {
            userId: payload.sub,
            userType: payload.type,
            socketId: socket.id,
          });

          socket.join(`${payload.type}_${payload.sub}`);

          socket.emit('authenticated', {
            success: true,
            userId: payload.sub,
            userType: payload.type,
            message: 'Successfully authenticated',
          });
          console.log(`User authenticated: ${payload.type} ${payload.sub}`);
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
          contactNo: '',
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
        this.connectedUsers.delete(socket.id);
        console.log(`User disconnected: ${socket.id}`);
      });
    });
  }

  // Send message to specific conversation
  public sendMessageToConversation(conversationId: number, message: any) {
    this.io.to(`conversation_${conversationId}`).emit('new_message', message);
  }

  // Send message to specific user
  public sendMessageToUser(userId: number, userType: 'service_provider' | 'consumer', message: any) {
    this.io.to(`${userType}_${userId}`).emit('new_message', message);
  }

  // Send notification to user
  public sendNotification(userId: number, userType: 'service_provider' | 'consumer', notification: any) {
    this.io.to(`${userType}_${userId}`).emit('notification', notification);
  }

  // Broadcast read receipts to everyone in the conversation room
  public sendMessagesReadToConversation(
    conversationId: number,
    readByUserId: number,
    readByUserType: 'service_provider' | 'consumer',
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
    userType: 'service_provider' | 'consumer',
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
