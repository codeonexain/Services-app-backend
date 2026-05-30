import { Router, Request, Response, NextFunction } from 'express';
import { prismaService } from '../services/prisma.service';
import fs from 'fs';
import path from 'path';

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
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        cnicFrontPath: true,
        cnicBackPath: true,
      },
    });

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
    res.json({ success: true, data: consumer });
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
    res.json({ success: true, data: sp });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// Diagnostic: list files in uploads (admin only)
router.get('/uploads', async (req: Request, res: Response) => {
  try {
    const dir = req.query.dir?.toString() || '';
    const uploadsRoot = path.join(__dirname, '..', '..', 'public', 'uploads');
    const target = dir ? path.join(uploadsRoot, dir) : uploadsRoot;
    if (!fs.existsSync(target)) return res.status(404).json({ success: false, message: 'Directory not found', path: target });
    const files = fs.readdirSync(target).map(f => ({ name: f }));
    return res.json({ success: true, path: target, files });
  } catch (error) {
    console.error('Error listing uploads directory:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

export default router;
