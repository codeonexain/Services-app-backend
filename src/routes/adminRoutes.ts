import { Router, Request, Response, NextFunction } from 'express';
import { prismaService } from '../services/prisma.service';

const router = Router();
const ADMIN_KEY = 'hoj7021kfdev';

// Admin auth middleware
function adminAuth(req: Request, res: Response, next: NextFunction) {
  if (req.headers['x-admin-key'] !== ADMIN_KEY) {
    return res.status(403).json({ error: 'Forbidden', message: 'Invalid admin key' });
  }
  next();
}

router.use(adminAuth);

// GET /api/admin/stats — total counts
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const [totalConsumers, totalServiceProviders, activeServiceProviders] = await Promise.all([
      prismaService.getPrismaClient().consumer.count(),
      prismaService.getPrismaClient().serviceProvider.count(),
      prismaService.getPrismaClient().serviceProvider.count({ where: { isActive: true } }),
    ]);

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
        is_payment: true,
        subscriptionStartDate: true,
        subscriptionEndDate: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
      },
    });

    res.json({ success: true, data: serviceProviders });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
