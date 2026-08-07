import jwt from 'jsonwebtoken';
import { isProductionEnv } from './env';

export type UserType = 'consumer' | 'service_provider' | 'support_agent';

export interface AuthTokenPayload {
  sub: number;
  type: UserType;
  email: string;
  contactNo?: string;
}

const DEFAULT_EXPIRY = '24h';
const REFRESH_EXPIRY = '60d';
const MAX_AGE_SECONDS = 24 * 60 * 60;

/// Token scope claim. Access tokens are short-lived and sent on every request;
/// refresh tokens are long-lived and only accepted by POST /api/auth/refresh.
type TokenScope = 'access' | 'refresh';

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
  return jwt.sign({ ...payload, scope: 'access' }, getJwtSecret(), { expiresIn: DEFAULT_EXPIRY });
}

export function signRefreshToken(payload: AuthTokenPayload): string {
  return jwt.sign({ ...payload, scope: 'refresh' }, getJwtSecret(), { expiresIn: REFRESH_EXPIRY });
}

/// Verifies the signature/expiry and validates the required claims. Returns the
/// payload plus its scope so callers can enforce access-vs-refresh separation.
function decodeToken(token: string): AuthTokenPayload & { scope: TokenScope | undefined } {
  const decoded = jwt.verify(token, getJwtSecret());
  if (typeof decoded === 'string' || !decoded || typeof decoded !== 'object') {
    throw new jwt.JsonWebTokenError('Invalid token payload');
  }

  const { sub, type, email, contactNo, scope } = decoded as unknown as AuthTokenPayload & {
    scope?: TokenScope;
  };
  if (!sub || !type || !email) {
    throw new jwt.JsonWebTokenError('Invalid token payload');
  }
  if (type !== 'consumer' && type !== 'service_provider' && type !== 'support_agent') {
    throw new jwt.JsonWebTokenError('Invalid user type in token');
  }

  return {
    sub: Number(sub),
    type,
    email: String(email),
    ...(contactNo ? { contactNo: String(contactNo) } : {}),
    scope,
  };
}

export function verifyAccessToken(token: string): AuthTokenPayload {
  const { sub, type, email, contactNo, scope } = decodeToken(token);
  // Reject refresh tokens presented as access tokens. Tokens issued before the
  // refresh feature carry no scope claim and remain valid as access tokens.
  if (scope === 'refresh') {
    throw new jwt.JsonWebTokenError('Refresh token cannot be used for authentication');
  }
  return { sub, type, email, ...(contactNo ? { contactNo } : {}) };
}

export function verifyRefreshToken(token: string): AuthTokenPayload {
  const { sub, type, email, contactNo, scope } = decodeToken(token);
  if (scope !== 'refresh') {
    throw new jwt.JsonWebTokenError('Not a refresh token');
  }
  return { sub, type, email, ...(contactNo ? { contactNo } : {}) };
}

export { MAX_AGE_SECONDS };
