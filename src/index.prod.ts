import express from 'express';
import cron from 'node-cron';
import { PrismaClient } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { serviceProviderRoutes } from './routes/serviceProviderRoutes';
import { otpRoutes } from './routes/otpRoutes';
import consumerRoutes from './routes/consumerRoutes';
import { prismaService } from './services/prisma.service';
import { setupSwagger } from './swagger';
import path from 'path';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import smsRoutes from './routes/smsRoutes';
import reviewRoutes from './routes/reviewRoutes';
import { conversationRoutes, initializeConversationServices } from './routes/conversationRoutes';
import { notificationRoutes, initializeNotificationServices } from './routes/notificationRoutes';
import { SocketService } from './services/socket.service';
import { MessagingService } from './services/messaging.service';
import { NotificationService } from './services/notification.service';
import adminRoutes from './routes/adminRoutes';

const app = express();
const prisma = new PrismaClient();

// Schedule OTP cleanup every day at 8 PM
cron.schedule('15 20 * * *', async () => {
  const now = new Date();
  const result = await prisma.otpCode.deleteMany({
    where: {
      expiresAt: { lt: now }
    },
  });
  if (result.count > 0) {
    console.log(`[OTP Cleanup] Deleted ${result.count} expired OTP codes at ${now.toISOString()}`);
  }
});
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Create HTTP server for Socket.IO
import { createServer } from 'http';
const server = createServer(app);

// Initialize socket and messaging services
const socketService = new SocketService(server);
const messagingService = new MessagingService(socketService);
const notificationService = new NotificationService(socketService);

// Set notification service in messaging service
messagingService.setNotificationService(notificationService);

// Initialize conversation routes with services
initializeConversationServices(messagingService, socketService);

// Initialize notification routes with services
initializeNotificationServices(notificationService);


app.use(helmet());
app.use(compression());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, 
  max: 100 
});
app.use('/api/', limiter);


app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));


setupSwagger(app);


app.use((req: Request, res: Response, next: NextFunction) => {
  const allowedOrigins = [
    'https://hojaega.pk',
    'https://qa.hojaega.pk',
    'https://www.hojaega.pk',
    'http://localhost:3000',
    'http://127.0.0.1:3000'
  ];
  const origin = req.headers.origin;
  
  if (origin && allowedOrigins.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
  }
  
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Allow-Credentials', 'true');
  
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
  } else {
    next();
  }
});


app.use((req: Request, res: Response, next: NextFunction) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path} - ${req.ip}`);
  next();
});

// Custom route handler for root - must come BEFORE static middleware
app.get('/', (req: Request, res: Response) => {
  // During development - show coming soon page
  res.sendFile(path.join(__dirname, '../public', 'coming-soon.html'));
  
  // When ready to launch - switch to full landing page
  // res.sendFile(path.join(__dirname, '../public', 'index.html'));
});

app.use(express.static(path.join(__dirname, '../public')));

// Serve uploaded files (CNIC images etc.) under /api/uploads to match frontend ApiConfig.baseUrl
app.use('/api/uploads', express.static(path.join(__dirname, '../public/uploads')));


app.use('/api', serviceProviderRoutes);
app.use('/api', consumerRoutes);
app.use('/api', otpRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api', conversationRoutes);
app.use('/api', notificationRoutes);
app.use('/sms', smsRoutes);
app.use('/api/admin', adminRoutes);


app.get('/health', (req: Request, res: Response) => {
  res.json({ 
    status: 'OK', 
    message: 'Service Provider API is running',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV || 'production'
  });
});


app.use(/(.*)/, (req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: 'Endpoint not found',
    path: req.originalUrl
  });
});


app.use((error: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('Global error handler:', error);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong'
  });
});


async function startServer() {
  try {
    await prismaService.connect();
    
    server.listen(Number(PORT), String(HOST), () => {
      console.log('✅ Service Provider API is running!');
      console.log(`Server: http://${HOST}:${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'production'}`);
      console.log(`Socket.IO server is running on the same port`);
      console.log(`Health check: /health`);
      console.log(`API endpoints: /api`);
    });

  } catch (error: any) {
    console.error('❌ Database connection failed:', error);
    process.exit(1);
  }
}

startServer();

process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  await prismaService.disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  await prismaService.disconnect();
  process.exit(0);
});
