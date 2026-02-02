import express from 'express';
import cron from 'node-cron';
import { PrismaClient } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { serviceProviderRoutes } from './routes/serviceProviderRoutes';
import { serviceProviderSigninRoutes } from './routes/serviceProviderSignin';
import { otpRoutes } from './routes/otpRoutes';
import consumerRoutes from './routes/consumerRoutes';
import { prismaService } from './services/prisma.service';
import { SubscriptionService } from './services/subscription.service';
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


app.use('/screenshots', express.static(path.join(__dirname, '../screenshots')));


import fs from 'fs';
const screenshotsDir = path.join(__dirname, '../screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}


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
app.use(express.static(path.join(__dirname, '../public')));


app.use('/api', serviceProviderRoutes);
app.use('/api', serviceProviderSigninRoutes);
app.use('/api', consumerRoutes);
app.use('/api', otpRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api', conversationRoutes);
app.use('/api', notificationRoutes);
app.use('/sms', smsRoutes);


app.get('/health', (req: Request, res: Response) => {
  res.json({ 
    status: 'OK', 
    message: 'Service Provider API is running',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV || 'production'
  });
});


app.get('/', (req: Request, res: Response) => {
  res.json({
    message: 'Welcome to Service Provider API',
    domains: ['https://hojaega.pk (Production)', 'https://qa.hojaega.pk (QA)'],
    version: process.env.npm_package_version || '1.0.0',
    endpoints: {
      health: '/health',
      api: '/api',
      documentation: '/api/docs',
      spEndpoints: {
        create: '/api/sp-create',
        list: '/api/sp-list',
        get: '/api/sp-get/{id}',
        update: '/api/sp-update/{id}',
        delete: '/api/sp-delete/{id}',
        filter: '/api/sp-filter (POST)',
        stats: '/api/sp-stats',
        cities: '/api/cities',
        pending: '/api/sp-pending',
        subscriptionStatus: '/api/sp-subscription-status/{id}',
        renewSubscription: '/api/sp-renew-subscription/{id} (POST)',
        paymentUpload: '/api/payment-upload',
        signin: '/api/sp-signin'
      },
      consumerEndpoints: {
        create: '/api/consumer-create',
        signin: '/api/consumer-signin',
        forgotPassword: '/api/forgot-password (POST)'
      },
      otpEndpoints: {
        request: '/api/otp/request (POST)',
        verify: '/api/otp/verify (POST)',
        pinResetRequest: '/api/otp/pin-reset-request (POST)'
      },
      pinResetEndpoints: {
        unified: '/api/forgot-password (POST) - Works for both consumers and service providers'
      },
      smsEndpoints: {
        send: '/sms/send (POST)'
      },
      reviewEndpoints: {
        submitReview: '/api/reviews (POST) - Submit a review for a service provider',
        getProviderReviews: '/api/reviews/provider/{providerId} (GET) - Get all reviews for a specific provider',
        getConsumerReviews: '/api/reviews/consumer/{consumerId} (GET) - Get all reviews by a specific consumer',
        getAverageRating: '/api/reviews/provider/{providerId}/average (GET) - Get average rating for a provider'
      },
      conversationEndpoints: {
        // Conversation Management
        createConversation: '/api/conversation (POST) - Create new conversation',
        updateStatus: '/api/conversation/{id}/status (PUT)',
        
        // Message Management
        sendMessage: '/api/message (POST) - Simple API: only requires id and content',
        getMessagesSimple: '/api/messages?id={conversationId} (GET) - Fetch all messages by conversation id',
        markAsRead: '/api/conversation/{id}/read (PUT)',
      },
      notificationEndpoints: {
        getNotifications: '/api/notifications?userId={id}&userType={type} (GET) - Get all notifications for a user',
        deleteNotification: '/api/notifications/{id} (DELETE) - Delete notification',
        createNotification: '/api/notifications/create (POST) - Create custom notification (admin/system use)'
      }
    }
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

    // Run subscription check immediately on startup
    console.log('Running initial subscription check...');
    await SubscriptionService.checkAndUpdateSubscriptions();

    // Schedule subscription check to run every 24 hours (86400000 ms)
    setInterval(async () => {
      console.log('Running scheduled subscription check...');
      await SubscriptionService.checkAndUpdateSubscriptions();
    }, 86400000); // 24 hours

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
