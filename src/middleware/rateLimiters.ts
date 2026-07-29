import rateLimit from 'express-rate-limit';
import { Request } from 'express';

function emailKey(req: Request): string {
  const body = req.body as { email?: string } | undefined;
  return body?.email ? String(body.email).trim().toLowerCase() : req.ip || 'unknown';
}

/// Rate-limit key that isolates each authenticated user by their bearer token,
/// falling back to client IP for anonymous requests. Prevents one user (or many
/// users behind a shared carrier NAT) from exhausting another's budget.
function userOrIpKey(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return req.ip || 'unknown';
}

export const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // Per authenticated user (not per IP). Headroom for the client's 30s
  // notification poll (~30/15min) plus normal browsing on top.
  max: 300,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: 'Rate limit exceeded. Please try again later.',
  },
});

export const chatApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many chat requests',
    message: 'Chat rate limit exceeded. Please wait a moment and try again.',
  },
});

export const signInLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many sign-in attempts',
    message: 'Too many sign-in attempts from this IP. Try again in 15 minutes.',
  },
});

export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many requests',
    message: 'Too many token refresh attempts. Please sign in again.',
  },
});

export const otpRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  keyGenerator: emailKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP requests for this email. Try again in an hour.',
  },
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: emailKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP verification attempts. Try again later.',
  },
});

export const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: emailKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: 'Too many password reset attempts for this email. Try again in an hour.',
  },
});

export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: 'Admin API rate limit exceeded. Try again later.',
  },
});

export const smsLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many requests',
    message: 'SMS endpoint rate limit exceeded.',
  },
});
