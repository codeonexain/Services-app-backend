import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { adminLimiter, globalApiLimiter, smsLimiter } from './rateLimiters';

export function applySecurityMiddleware(app: express.Application): void {
  app.use(helmet());
  app.use(compression());
  app.use('/api/', globalApiLimiter);
  app.use('/api/admin', adminLimiter);
  app.use('/sms', smsLimiter);
}

export function applyCors(app: express.Application, allowedOrigins: string[]): void {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;

    if (origin && allowedOrigins.includes(origin)) {
      res.header('Access-Control-Allow-Origin', origin);
    }

    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header(
      'Access-Control-Allow-Headers',
      'Origin, X-Requested-With, Content-Type, Accept, Authorization, x-admin-key',
    );
    res.header('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
    } else {
      next();
    }
  });
}

export function applyRequestLogging(app: express.Application): void {
  app.use((req: Request, _res: Response, next: NextFunction) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path} - ${req.ip}`);
    next();
  });
}
