import { Router, Request, Response } from 'express';
import { prismaService } from '../services/prisma.service';
import { adminAuth } from '../middleware/adminAuth';
import { sanitizeConsumer, sanitizeServiceProvider } from '../utils/sanitizeResponse';
import { logAdminAction } from '../utils/adminAudit';
import fs from 'fs';
import path from 'path';

const router = Router();
const uploadsCnicRoot = path.join(__dirname, '..', '..', 'public', 'uploads', 'cnic');

router.use(adminAuth);

// GET /api/admin/stats — total counts
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const [totalConsumers, totalServiceProviders, activeServiceProviders] = await Promise.all([
      prismaService.getPrismaClient().consumer.count(),
      prismaService.getPrismaClient().serviceProvider.count(),
      prismaService.getPrismaClient().serviceProvider.count({ where: { isActive: true } }),
    ]);

    logAdminAction('admin.stats', req);
    res.json({
      success: true,
      data: {
        totalConsumers,
        totalServiceProviders,
        activeServiceProviders,
      },
    });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/consumers — list all consumers
router.get('/consumers', async (req: Request, res: Response) => {
  try {
    const consumers = await (prismaService.getPrismaClient() as any).consumer.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        city: true,
        contactNo: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
      },
    });

    logAdminAction('admin.list_consumers', req, { count: consumers.length });
    res.json({ success: true, data: consumers });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/service-providers — list all service providers
router.get('/service-providers', async (req: Request, res: Response) => {
  try {
    const serviceProviders = await (prismaService.getPrismaClient() as any).serviceProvider.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        city: true,
        skillset: true,
        contactNo: true,
        isActive: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        cnicFrontPath: true,
        cnicBackPath: true,
        profilePicPath: true,
      },
    });

    logAdminAction('admin.list_service_providers', req, { count: serviceProviders.length });
    res.json({ success: true, data: serviceProviders });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/consumers/:id — get consumer details
router.get('/consumers/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, message: 'ID is required' });
    const consumer = await (prismaService.getPrismaClient() as any).consumer.findFirst({
      where: { id: parseInt(id) }
    });
    if (!consumer) return res.status(404).json({ success: false, message: 'Consumer not found' });
    logAdminAction('admin.view_consumer', req, { consumerId: consumer.id });
    res.json({ success: true, data: sanitizeConsumer(consumer as Record<string, unknown>) });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// GET /api/admin/service-providers/:id — get service provider details
router.get('/service-providers/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, message: 'ID is required' });
    const sp = await (prismaService.getPrismaClient() as any).serviceProvider.findFirst({
      where: { id: parseInt(id) }
    });
    if (!sp) return res.status(404).json({ success: false, message: 'Service provider not found' });
    logAdminAction('admin.view_service_provider', req, {
      serviceProviderId: sp.id,
      hasCnic: Boolean(sp.cnicFrontPath || sp.cnicBackPath),
    });
    res.json({ success: true, data: sanitizeServiceProvider(sp as Record<string, unknown>) });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// Diagnostic: list files in uploads (admin only)
router.get('/uploads', async (req: Request, res: Response) => {
  try {
    const uploadsRoot = path.join(__dirname, '..', '..', 'public', 'uploads', 'cnic');
    if (!fs.existsSync(uploadsRoot)) {
      return res.status(404).json({ success: false, message: 'Directory not found' });
    }
    const files = fs.readdirSync(uploadsRoot).map(f => ({ name: f }));
    logAdminAction('admin.list_uploads', req, { fileCount: files.length });
    return res.json({ success: true, files });
  } catch (error) {
    console.error('Error listing uploads directory:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// Serve uploaded CNIC / profile images (admin auth required — replaces public /api/uploads)
router.get('/uploads/file/:filename', async (req: Request, res: Response) => {
  try {
    const filename = path.basename(req.params.filename ?? '');
    if (!filename) {
      return res.status(400).json({ success: false, message: 'Filename is required' });
    }

    const filePath = path.resolve(uploadsCnicRoot, filename);
    const rootResolved = path.resolve(uploadsCnicRoot);
    if (!filePath.startsWith(rootResolved)) {
      return res.status(400).json({ success: false, message: 'Invalid file path' });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'File not found' });
    }

    logAdminAction('admin.view_upload_file', req, { filename });
    return res.sendFile(filePath);
  } catch (error) {
    console.error('Error serving admin upload file:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// GET /api/admin/conversations - paginated list for admin panel
router.get('/conversations', async (req: Request, res: Response) => {
  try {
    const page = parseInt((req.query.page as string) || '1');
    const perPage = parseInt((req.query.perPage as string) || '20');
    const skip = (page - 1) * perPage;

    // Basic list of conversations with participant summary
    const conversations = await prismaService.getPrismaClient().conversation.findMany({
      orderBy: { lastMessageAt: 'desc' },
      take: perPage,
      skip,
      include: {
        serviceProvider: { select: { id: true, name: true, city: true } },
        consumer: { select: { id: true, name: true, city: true } },
      },
    });

    const total = await prismaService.getPrismaClient().conversation.count();

    // Enrich each conversation with lastMessage and unread count
    const items = await Promise.all(conversations.map(async (conv) => {
      const lastMessage = await prismaService.getPrismaClient().message.findFirst({
        where: { conversationId: conv.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, content: true, createdAt: true, senderId: true, senderType: true },
      });

      const unreadCount = await prismaService.getPrismaClient().message.count({
        where: { conversationId: conv.id, isRead: false },
      });

      return {
        id: conv.id,
        participants: {
          serviceProvider: conv.serviceProvider,
          consumer: conv.consumer,
        },
        lastMessage,
        unreadCount,
        updatedAt: conv.lastMessageAt,
      };
    }));

    logAdminAction('admin.list_conversations', req, { page, perPage, total });
    return res.json({ success: true, data: items, total, page, perPage });
  } catch (error) {
    console.error('Error fetching admin conversations:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// POST /api/admin/conversations/seed - create sample conversation + messages for testing
// NOTE: this route is DEV/QA only. It will only be registered when
// the environment variable ENABLE_DEV_SEED is set to 'true' and
// NODE_ENV is not 'production'. This prevents accidental use on prod.
if (process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEV_SEED === 'true') {
  router.post('/conversations/seed', async (req: Request, res: Response) => {
    try {
      const prisma = prismaService.getPrismaClient();

      // Create a sample consumer
      const consumer = await prisma.consumer.create({
        data: {
          name: 'Test Consumer',
          city: 'Test City',
          pin: '0000',
          contactNo: '0000000000'
        }
      });

      // Create a sample service provider
      const serviceProvider = await prisma.serviceProvider.create({
        data: {
          name: 'Test Provider',
          city: 'Test City',
          skillset: 'Testing',
          contactNo: '1111111111'
        }
      });

      // Create conversation
      const conversation = await prisma.conversation.create({
        data: {
          serviceProviderId: serviceProvider.id,
          consumerId: consumer.id,
        }
      });

      // Create sample messages
      const now = new Date();
      const messages = await prisma.message.createMany({
        data: [
          {
            conversationId: conversation.id,
            senderId: consumer.id,
            senderType: 'consumer',
            content: 'Hello, I need help with a booking.',
            createdAt: now
          },
          {
            conversationId: conversation.id,
            senderId: serviceProvider.id,
            senderType: 'service_provider',
            content: 'Sure, how can I assist?',
            createdAt: new Date(now.getTime() + 1000)
          }
        ]
      });

      // Update conversation lastMessageAt
      await prisma.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: new Date() } });

      return res.json({ success: true, data: { consumer, serviceProvider, conversation, messagesCount: messages.count } });
    } catch (error) {
      console.error('Error seeding conversations:', error);
      return res.status(500).json({ success: false, error: 'Failed to seed conversations' });
    }
  });
} else {
  // If not enabled, do not register the route. Optionally log so deploys are obvious.
  console.log('Dev seed endpoint for /api/admin/conversations/seed is disabled. Set ENABLE_DEV_SEED=true and NODE_ENV!=production to enable.');
}

export default router;
