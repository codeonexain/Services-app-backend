import { Server as SocketIOServer } from 'socket.io';
import { Server as HTTPServer } from 'http';
import { prismaService } from './prisma.service';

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

      // Handle user authentication
      socket.on('authenticate', async (data: { userId: number; userType: 'service_provider' | 'consumer' }) => {
        try {
          // Verify user exists
          if (data.userType === 'service_provider') {
            const user = await prismaService.getPrismaClient().serviceProvider.findUnique({
              where: { id: data.userId }
            });
            if (!user) {
              socket.emit('auth_error', { message: 'Service provider not found' });
              return;
            }
          } else {
            const user = await prismaService.getPrismaClient().consumer.findUnique({
              where: { id: data.userId }
            });
            if (!user) {
              socket.emit('auth_error', { message: 'Consumer not found' });
              return;
            }
          }

          // Store user connection
          this.connectedUsers.set(socket.id, {
            userId: data.userId,
            userType: data.userType,
            socketId: socket.id
          });

          // Join user-specific room
          socket.join(`${data.userType}_${data.userId}`);
          
          socket.emit('authenticated', { 
            success: true,
            userId: data.userId,
            userType: data.userType,
            message: 'Successfully authenticated' 
          });
          console.log(`User authenticated: ${data.userType} ${data.userId}`);
        } catch (error) {
          console.error('Authentication error:', error);
          socket.emit('auth_error', { message: 'Authentication failed' });
        }
      });

      // Handle joining conversation
      socket.on('join_conversation', (conversationId: number) => {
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

      // Handle joining user room
      socket.on('join_user_room', (data: { userId: number; userType: string }) => {
        const roomName = `${data.userType}_${data.userId}`;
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
