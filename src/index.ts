import 'dotenv/config';
import express from 'express';
import { Request, Response } from 'express';
import { createServer } from 'http';
import path from 'path';
import { serviceProviderRoutes } from './routes/serviceProviderRoutes';
import { otpRoutes } from './routes/otpRoutes';
import consumerRoutes from './routes/consumerRoutes';
import authRoutes from './routes/authRoutes';
import { conversationRoutes, initializeConversationServices } from './routes/conversationRoutes';
import { notificationRoutes, initializeNotificationServices } from './routes/notificationRoutes';
import { prismaService } from './services/prisma.service';
import { SocketService } from './services/socket.service';
import { MessagingService } from './services/messaging.service';
import { NotificationService } from './services/notification.service';
import { setupSwagger } from './swagger';
import reviewRoutes from './routes/reviewRoutes';
import smsRoutes from './routes/smsRoutes';
import adminRoutes from './routes/adminRoutes';
import { reportRoutes } from './routes/reportRoutes';
import { validateAdminKeyConfig } from './middleware/adminAuth';
import { validateJwtConfig } from './utils/jwt';
import { applyCors, applySecurityMiddleware } from './middleware/security';
import { globalApiLimiter } from './middleware/rateLimiters';

validateAdminKeyConfig();
validateJwtConfig();

const app = express();
const server = createServer(app);
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const socketService = new SocketService(server);
const messagingService = new MessagingService(socketService);
const notificationService = new NotificationService(socketService);

messagingService.setNotificationService(notificationService);
initializeConversationServices(messagingService, socketService);
initializeNotificationServices(notificationService);

applySecurityMiddleware(app);
applyCors(app, ['http://localhost:3000', 'http://127.0.0.1:3000']);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

setupSwagger(app);

app.use('/api/admin', adminRoutes);
app.use('/api', authRoutes);
app.use('/api', conversationRoutes);
app.use('/api', globalApiLimiter);
app.use('/api', serviceProviderRoutes);
app.use('/api', consumerRoutes);
app.use('/api', otpRoutes);
app.use('/api', notificationRoutes);
app.use('/sms', smsRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api', reportRoutes);

app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'OK',
    message: 'Service Provider API is running',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV || 'development',
  });
});

app.get(['/analytics', '/analytics.html'], (req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'public', 'analytics.html'));
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req: Request, res: Response) => {
  res.json({
    message: 'Welcome to Service Provider API',
    domain: 'localhost:3000 (Development)',
    version: process.env.npm_package_version || '1.0.0',
    endpoints: {
      health: `http://localhost:${PORT}/health`,
      api: `http://localhost:${PORT}/api`,
      documentation: `http://localhost:${PORT}/api-docs`,
      analytics: `http://localhost:${PORT}/analytics`,
    },
  });
});

async function startServer() {
  try {
    await prismaService.connect();

    server.listen(Number(PORT), String(HOST), () => {
      console.log('Service Provider API is running!');
      console.log(`Server: http://${HOST}:${PORT}`);
      console.log(`Socket.IO server is running on the same port`);
    });
  } catch (error: unknown) {
    console.error('Database connection failed:', error);
    process.exit(1);
  }
}

startServer();
