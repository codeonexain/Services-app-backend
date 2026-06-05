import jwt from 'jsonwebtoken';
import { isProductionEnv } from './env';

export type UserType = 'consumer' | 'service_provider';

export interface AuthTokenPayload {
  sub: number;
  type: UserType;
  contactNo: string;
}

const DEFAULT_EXPIRY = '24h';
const MAX_AGE_SECONDS = 24 * 60 * 60;

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret && isProductionEnv()) {
    console.error('FATAL: JWT_SECRET environment variable is required in production');
    process.exit(1);
  }
  if (!secret) {
    console.warn('WARNING: JWT_SECRET not set — using insecure dev fallback');
    return 'dev-insecure-jwt-secret-change-me';
  }
  return secret;
}

export function validateJwtConfig(): void {
  getJwtSecret();
}

export function signAccessToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: DEFAULT_EXPIRY });
}

export function verifyAccessToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, getJwtSecret());
  if (typeof decoded === 'string' || !decoded || typeof decoded !== 'object') {
    throw new jwt.JsonWebTokenError('Invalid token payload');
  }

  const { sub, type, contactNo } = decoded as unknown as AuthTokenPayload;
  if (!sub || !type || !contactNo) {
    throw new jwt.JsonWebTokenError('Invalid token payload');
  }
  if (type !== 'consumer' && type !== 'service_provider') {
    throw new jwt.JsonWebTokenError('Invalid user type in token');
  }

  return { sub: Number(sub), type, contactNo: String(contactNo) };
}

export { MAX_AGE_SECONDS };
