import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, UserType } from '../utils/jwt';

export interface AuthUser {
  sub: number;
  type: UserType;
  email: string;
  contactNo?: string;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Authentication required. Provide Authorization: Bearer <token>',
    });
  }

  try {
    req.auth = verifyAccessToken(token);
    next();
  } catch {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Invalid or expired token',
    });
  }
}

export function requireUserType(...allowed: UserType[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (!allowed.includes(req.auth.type)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to access this resource',
      });
    }
    next();
  };
}

export function requireSelfParam(paramName: string = 'id') {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    const raw = req.params[paramName];
    const resourceId = parseInt(String(raw), 10);
    if (isNaN(resourceId) || resourceId !== req.auth.sub) {
      return res.status(403).json({
        success: false,
        message: 'You can only access your own account data',
      });
    }
    next();
  };
}
