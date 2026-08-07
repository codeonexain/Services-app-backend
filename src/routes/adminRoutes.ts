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

// GET /api/admin/analytics/overview — dashboard totals + 14-day series
router.get('/analytics/overview', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();
    const days = 14;
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));

    const [
      serviceProviders,
      consumers,
      messages,
      chats,
      reviews,
      notifications,
      successfulLogins,
      failedLogins,
      messagesRecent,
      chatsRecent,
      reviewsRecent,
      notificationsRecent,
      loginsRecent,
      consumersRecent,
      providersRecent,
    ] = await Promise.all([
      prisma.serviceProvider.count(),
      prisma.consumer.count(),
      prisma.message.count(),
      prisma.conversation.count(),
      prisma.review.count(),
      prisma.notification.count(),
      prisma.loginAttempt.count({ where: { success: true } }),
      prisma.loginAttempt.count({ where: { success: false } }),
      prisma.message.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      prisma.conversation.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      prisma.review.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      prisma.notification.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      prisma.loginAttempt.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true, success: true },
      }),
      prisma.consumer.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      prisma.serviceProvider.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
    ]);

    const labels: string[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setDate(since.getDate() + i);
      labels.push(d.toISOString().slice(0, 10));
    }

    const emptySeries = () => Object.fromEntries(labels.map((d) => [d, 0])) as Record<string, number>;

    const bucket = (rows: { createdAt: Date }[], target: Record<string, number>) => {
      for (const row of rows) {
        const key = row.createdAt.toISOString().slice(0, 10);
        if (Object.prototype.hasOwnProperty.call(target, key)) {
          target[key] = (target[key] ?? 0) + 1;
        }
      }
    };

    const seriesMessages = emptySeries();
    const seriesChats = emptySeries();
    const seriesReviews = emptySeries();
    const seriesNotifications = emptySeries();
    const seriesSuccessfulLogins = emptySeries();
    const seriesFailedLogins = emptySeries();
    const seriesConsumers = emptySeries();
    const seriesProviders = emptySeries();

    bucket(messagesRecent, seriesMessages);
    bucket(chatsRecent, seriesChats);
    bucket(reviewsRecent, seriesReviews);
    bucket(notificationsRecent, seriesNotifications);
    bucket(consumersRecent, seriesConsumers);
    bucket(providersRecent, seriesProviders);
    for (const row of loginsRecent) {
      const key = row.createdAt.toISOString().slice(0, 10);
      if (!Object.prototype.hasOwnProperty.call(seriesSuccessfulLogins, key)) continue;
      if (row.success) {
        seriesSuccessfulLogins[key] = (seriesSuccessfulLogins[key] ?? 0) + 1;
      } else {
        seriesFailedLogins[key] = (seriesFailedLogins[key] ?? 0) + 1;
      }
    }

    const toArray = (map: Record<string, number>) => labels.map((d) => map[d] ?? 0);

    logAdminAction('admin.analytics_overview', req);
    res.json({
      success: true,
      data: {
        totals: {
          serviceProviders,
          consumers,
          messages,
          chats,
          reviews,
          notifications,
          successfulLogins,
          failedLogins,
        },
        series: {
          labels,
          messages: toArray(seriesMessages),
          chats: toArray(seriesChats),
          reviews: toArray(seriesReviews),
          notifications: toArray(seriesNotifications),
          successfulLogins: toArray(seriesSuccessfulLogins),
          failedLogins: toArray(seriesFailedLogins),
          consumers: toArray(seriesConsumers),
          serviceProviders: toArray(seriesProviders),
        },
      },
    });
  } catch (error) {
    console.error('Error fetching analytics overview:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/login-attempts — drill-down list for a KPI click
router.get('/analytics/login-attempts', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();
    const success = req.query.success === 'true';
    const limit = Math.min(Number(req.query.limit) || 100, 500);

    const attempts = await prisma.loginAttempt.findMany({
      where: { success },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    const consumerIds = attempts
      .filter((a) => a.userType === 'consumer' && a.userId != null)
      .map((a) => a.userId as number);
    const providerIds = attempts
      .filter((a) => a.userType === 'service_provider' && a.userId != null)
      .map((a) => a.userId as number);

    const [consumers, providers] = await Promise.all([
      consumerIds.length
        ? prisma.consumer.findMany({ where: { id: { in: consumerIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      providerIds.length
        ? prisma.serviceProvider.findMany({ where: { id: { in: providerIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
    ]);

    const consumerNames = new Map(consumers.map((c) => [c.id, c.name]));
    const providerNames = new Map(providers.map((p) => [p.id, p.name]));

    const data = attempts.map((a) => ({
      id: a.id,
      userType: a.userType,
      contactNo: a.contactNo,
      name:
        a.userId != null
          ? (a.userType === 'consumer' ? consumerNames.get(a.userId) : providerNames.get(a.userId)) ?? null
          : null,
      createdAt: a.createdAt,
    }));

    logAdminAction('admin.analytics_login_attempts', req);
    res.json({ success: true, data });
  } catch (error) {
    console.error('Error fetching login attempts:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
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
        email: true,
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
        email: true,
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
    res.json({ success: true, data: sanitizeServiceProvider(sp as Record<string, unknown>, 'private') });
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

// GET /api/admin/conversations/:id/messages — full message thread for one conversation.
// Unlike the participant-gated /api/conversation endpoint, this is admin-only and returns
// every message (no per-viewer hiddenFor / deletedForAll filtering) for moderation.
router.get('/conversations/:id/messages', async (req: Request, res: Response) => {
  try {
    const conversationId = parseInt((req.params.id as string) || '', 10);
    if (isNaN(conversationId)) {
      return res.status(400).json({ success: false, error: 'Conversation ID must be a valid number' });
    }

    const conversation = await prismaService.getPrismaClient().conversation.findUnique({
      where: { id: conversationId },
      include: {
        serviceProvider: { select: { id: true, name: true, city: true, skillset: true, profilePicPath: true } },
        consumer: { select: { id: true, name: true, city: true } },
      },
    });
    if (!conversation) {
      return res.status(404).json({ success: false, error: 'Conversation not found' });
    }

    const limit = Math.min(parseInt((req.query.limit as string) || '100', 10) || 100, 200);
    const messages = await prismaService.getPrismaClient().message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        conversationId: true,
        senderId: true,
        senderType: true,
        content: true,
        isRead: true,
        createdAt: true,
      },
    });

    logAdminAction('admin.view_conversation', req, { conversationId, count: messages.length });
    return res.json({ success: true, conversation: { ...conversation, messages } });
  } catch (error) {
    console.error('Error fetching admin conversation messages:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// GET /api/admin/reports — paginated list of user-submitted reports
router.get('/reports', async (req: Request, res: Response) => {
  try {
    const page = parseInt((req.query.page as string) || '1');
    const perPage = parseInt((req.query.perPage as string) || '20');
    const skip = (page - 1) * perPage;
    const prisma = prismaService.getPrismaClient();

    const reports = await prisma.report.findMany({
      orderBy: { createdAt: 'desc' },
      take: perPage,
      skip,
    });

    const total = await prisma.report.count();

    // Resolve reporter/reported display names from the correct table by type.
    const nameFor = async (userType: string, userId: number): Promise<string | null> => {
      if (userType === 'consumer') {
        const c = await prisma.consumer.findUnique({ where: { id: userId }, select: { name: true } });
        return c?.name ?? null;
      }
      if (userType === 'service_provider') {
        const sp = await prisma.serviceProvider.findUnique({ where: { id: userId }, select: { name: true } });
        return sp?.name ?? null;
      }
      return null;
    };

    const items = await Promise.all(
      reports.map(async (r) => {
        const [reporterName, reportedName] = await Promise.all([
          nameFor(r.reporterType, r.reporterId),
          nameFor(r.reportedType, r.reportedId),
        ]);
        return {
          id: r.id,
          reporter: { id: r.reporterId, type: r.reporterType, name: reporterName },
          reported: { id: r.reportedId, type: r.reportedType, name: reportedName },
          conversationId: r.conversationId,
          messageId: r.messageId,
          reason: r.reason,
          note: r.note,
          status: r.status,
          createdAt: r.createdAt,
          reviewedAt: r.reviewedAt,
        };
      }),
    );

    logAdminAction('admin.list_reports', req, { page, perPage, total });
    return res.json({ success: true, data: items, total, page, perPage });
  } catch (error) {
    console.error('Error fetching admin reports:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ==================== ANALYTICS ENDPOINTS ====================

// GET /api/admin/analytics/login-trends — login activity for last 7 days
router.get('/analytics/login-trends', async (req: Request, res: Response) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const prisma = prismaService.getPrismaClient();

    // Consumer logins
    const consumerLogins = await prisma.consumer.findMany({
      where: { lastLoginAt: { gte: sevenDaysAgo } },
      select: { lastLoginAt: true },
    });

    // Service Provider logins
    const spLogins = await prisma.serviceProvider.findMany({
      where: { lastLoginAt: { gte: sevenDaysAgo } },
      select: { lastLoginAt: true },
    });

    // Group by date
    const groupByDate = (logins: any[]) => {
      const grouped: { [key: string]: number } = {};
      logins.forEach((login) => {
        if (login.lastLoginAt) {
          const date = login.lastLoginAt.toISOString().split('T')[0];
          grouped[date] = (grouped[date] || 0) + 1;
        }
      });
      return Object.entries(grouped)
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, count]) => ({ date, count }));
    };

    logAdminAction('admin.analytics_login_trends', req);
    res.json({
      success: true,
      data: {
        consumers: groupByDate(consumerLogins),
        serviceProviders: groupByDate(spLogins),
      },
    });
  } catch (error) {
    console.error('Error fetching login trends:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/last-seen — user inactivity analysis
router.get('/analytics/last-seen', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Count consumers by last seen
    const [activeConsumers, inactiveWeekConsumers, inactiveMonthConsumers, neverLoggedConsumers] = await Promise.all([
      prisma.consumer.count({ where: { lastLoginAt: { gte: sevenDaysAgo } } }),
      prisma.consumer.count({ where: { lastLoginAt: { gte: thirtyDaysAgo, lt: sevenDaysAgo } } }),
      prisma.consumer.count({ where: { lastLoginAt: { lt: thirtyDaysAgo } } }),
      prisma.consumer.count({ where: { lastLoginAt: null } }),
    ]);

    const [activeSP, inactiveSPWeek, inactiveSPMonth, neverLoggedSP] = await Promise.all([
      prisma.serviceProvider.count({ where: { lastLoginAt: { gte: sevenDaysAgo } } }),
      prisma.serviceProvider.count({ where: { lastLoginAt: { gte: thirtyDaysAgo, lt: sevenDaysAgo } } }),
      prisma.serviceProvider.count({ where: { lastLoginAt: { lt: thirtyDaysAgo } } }),
      prisma.serviceProvider.count({ where: { lastLoginAt: null } }),
    ]);

    logAdminAction('admin.analytics_last_seen', req);
    res.json({
      success: true,
      data: {
        consumers: {
          activeLast7Days: activeConsumers,
          inactiveLast30Days: inactiveWeekConsumers,
          inactiveOver30Days: inactiveMonthConsumers,
          neverLogged: neverLoggedConsumers,
        },
        serviceProviders: {
          activeLast7Days: activeSP,
          inactiveLast30Days: inactiveSPWeek,
          inactiveOver30Days: inactiveSPMonth,
          neverLogged: neverLoggedSP,
        },
      },
    });
  } catch (error) {
    console.error('Error fetching last-seen analytics:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/peak-usage — logins by hour of day
router.get('/analytics/peak-usage', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Fetch logins from last 7 days
    const consumerLogins = await prisma.consumer.findMany({
      where: { lastLoginAt: { gte: sevenDaysAgo } },
      select: { lastLoginAt: true },
    });

    const spLogins = await prisma.serviceProvider.findMany({
      where: { lastLoginAt: { gte: sevenDaysAgo } },
      select: { lastLoginAt: true },
    });

    // Group by hour
    const groupByHour = (logins: any[]) => {
      const hourCounts = Array(24).fill(0);
      logins.forEach((login) => {
        if (login.lastLoginAt) {
          const hour = new Date(login.lastLoginAt).getHours();
          hourCounts[hour]++;
        }
      });
      return hourCounts.map((count, hour) => ({ hour: `${hour}:00`, count }));
    };

    logAdminAction('admin.analytics_peak_usage', req);
    res.json({
      success: true,
      data: {
        consumers: groupByHour(consumerLogins),
        serviceProviders: groupByHour(spLogins),
      },
    });
  } catch (error) {
    console.error('Error fetching peak usage:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/skill-distribution — providers by skill
router.get('/analytics/skill-distribution', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();

    const skills = await prisma.serviceProvider.groupBy({
      by: ['skillset'],
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
    });

    const data = skills.map((s) => ({
      skill: s.skillset,
      count: s._count.id,
    }));

    logAdminAction('admin.analytics_skill_distribution', req);
    res.json({ success: true, data });
  } catch (error) {
    console.error('Error fetching skill distribution:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/user-distribution — users by city
router.get('/analytics/user-distribution', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();

    // Consumers by city
    const consumersByCity = await prisma.consumer.groupBy({
      by: ['city'],
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
    });

    // Service Providers by city
    const spByCity = await prisma.serviceProvider.groupBy({
      by: ['city'],
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
    });

    logAdminAction('admin.analytics_user_distribution', req);
    res.json({
      success: true,
      data: {
        consumers: consumersByCity.map((c) => ({ city: c.city, count: c._count.id })),
        serviceProviders: spByCity.map((sp) => ({ city: sp.city, count: sp._count.id })),
      },
    });
  } catch (error) {
    console.error('Error fetching user distribution:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/growth-trends — new users per day (last 30 days)
router.get('/analytics/growth-trends', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // New consumers
    const newConsumers = await prisma.consumer.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { createdAt: true },
    });

    // New service providers
    const newSP = await prisma.serviceProvider.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { createdAt: true },
    });

    // Group by date
    const groupByDate = (users: any[]) => {
      const grouped: { [key: string]: number } = {};
      users.forEach((user) => {
        const date = user.createdAt.toISOString().split('T')[0];
        grouped[date] = (grouped[date] || 0) + 1;
      });
      return Object.entries(grouped)
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, count]) => ({ date, count }));
    };

    logAdminAction('admin.analytics_growth_trends', req);
    res.json({
      success: true,
      data: {
        consumers: groupByDate(newConsumers),
        serviceProviders: groupByDate(newSP),
      },
    });
  } catch (error) {
    console.error('Error fetching growth trends:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/error-tracking — failed logins, locked accounts, OTP failures
router.get('/analytics/error-tracking', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Count users with failed login attempts
    const consumersWithFailedLogins = await prisma.consumer.count({
      where: { failedLoginAttempts: { gt: 0 } },
    });

    const spWithFailedLogins = await prisma.serviceProvider.count({
      where: { failedLoginAttempts: { gt: 0 } },
    });

    // Count currently locked accounts
    const lockedConsumers = await prisma.consumer.count({
      where: { lockedUntil: { gt: new Date() } },
    });

    const lockedSP = await prisma.serviceProvider.count({
      where: { lockedUntil: { gt: new Date() } },
    });

    // Count failed OTP attempts (recent)
    const failedOtpAttempts = await prisma.otpCode.count({
      where: { createdAt: { gte: sevenDaysAgo }, attempts: { gt: 0 } },
    });

    logAdminAction('admin.analytics_error_tracking', req);
    res.json({
      success: true,
      data: {
        failedLogins: {
          consumers: consumersWithFailedLogins,
          serviceProviders: spWithFailedLogins,
        },
        lockedAccounts: {
          consumers: lockedConsumers,
          serviceProviders: lockedSP,
        },
        failedOtpAttempts: failedOtpAttempts,
      },
    });
  } catch (error) {
    console.error('Error fetching error tracking:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/analytics/file-uploads — CNIC and profile image upload stats
router.get('/analytics/file-uploads', async (req: Request, res: Response) => {
  try {
    const prisma = prismaService.getPrismaClient();

    // Count providers with CNIC uploads
    const [cnicFrontUploads, cnicBackUploads, profilePicUploads] = await Promise.all([
      prisma.serviceProvider.count({ where: { cnicFrontPath: { not: null } } }),
      prisma.serviceProvider.count({ where: { cnicBackPath: { not: null } } }),
      prisma.serviceProvider.count({ where: { profilePicPath: { not: null } } }),
    ]);

    // Count physical files in directory
    let physicalFileCount = 0;
    try {
      if (fs.existsSync(uploadsCnicRoot)) {
        physicalFileCount = fs.readdirSync(uploadsCnicRoot).length;
      }
    } catch (err) {
      console.warn('Could not read uploads directory:', err);
    }

    logAdminAction('admin.analytics_file_uploads', req);
    res.json({
      success: true,
      data: {
        cnicFrontPath: cnicFrontUploads,
        cnicBackPath: cnicBackUploads,
        profilePicPath: profilePicUploads,
        totalPhysicalFiles: physicalFileCount,
      },
    });
  } catch (error) {
    console.error('Error fetching file upload stats:', error);
    res.status(500).json({ error: 'Internal server error' });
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
          email: `seed.consumer.${Date.now()}@hojaega.local`,
          contactNo: '0000000000'
        }
      });

      // Create a sample service provider
      const serviceProvider = await prisma.serviceProvider.create({
        data: {
          name: 'Test Provider',
          city: 'Test City',
          skillset: 'Testing',
          email: `seed.sp.${Date.now()}@hojaega.local`,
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
