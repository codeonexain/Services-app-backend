import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { isProductionEnv } from '../utils/env';

const ADMIN_API_KEY = process.env.ADMIN_API_KEY;

export function validateAdminKeyConfig(): void {
  if (isProductionEnv() && !ADMIN_API_KEY) {
    console.error('FATAL: ADMIN_API_KEY environment variable is required in production');
    process.exit(1);
  }
  if (!ADMIN_API_KEY) {
    console.warn('WARNING: ADMIN_API_KEY is not set — admin routes will reject all requests');
  }
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function adminAuth(req: Request, res: Response, next: NextFunction) {
  if (!ADMIN_API_KEY) {
    return res.status(503).json({ error: 'Service Unavailable', message: 'Admin API is not configured' });
  }

  const provided = req.headers['x-admin-key'];
  if (typeof provided !== 'string' || !timingSafeEqualString(provided, ADMIN_API_KEY)) {
    return res.status(403).json({ error: 'Forbidden', message: 'Invalid admin key' });
  }

  next();
}
