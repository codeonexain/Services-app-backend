import express from 'express';
import bcrypt from 'bcrypt';
import { prismaService } from '../services/prisma.service';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt';
import { refreshLimiter, signInLimiter } from '../middleware/rateLimiters';
import { requireAuth } from '../middleware/auth';
import { isAccountLocked } from '../utils/accountLockout';
import { logError } from '../utils/logger';

const router = express.Router();

/**
 * Support staff sign-in for the in-app "Contact Us" chat inbox. Separate from
 * the static x-admin-key used by the read-only moderation panel — this gives
 * each agent a real, attributable identity (JWT sub) to reply as.
 */
router.post('/support/login', signInLimiter, async (req, res) => {
  const { email, password } = req.body as { email?: unknown; password?: unknown };

  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    return res.status(400).json({
      success: false,
      error: 'Bad Request',
      message: 'email and password are required',
    });
  }

  try {
    const prisma = prismaService.getPrismaClient();
    const agent = await prisma.supportAgent.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (!agent || !(await bcrypt.compare(password, agent.passwordHash))) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Invalid email or password',
      });
    }

    const claims = { sub: agent.id, type: 'support_agent' as const, email: agent.email };

    return res.json({
      success: true,
      token: signAccessToken(claims),
      refreshToken: signRefreshToken(claims),
      agent: { id: agent.id, name: agent.name, email: agent.email },
    });
  } catch (error) {
    logError('support-login', error, {});
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Failed to sign in. Please try again later.',
    });
  }
});

/**
 * Exchange a valid refresh token for a new access token (and a rotated refresh
 * token, giving active users a sliding 60-day window). Stateless: the refresh
 * token is a signed JWT, so there is no server-side session to revoke — a
 * client signs out simply by discarding its tokens.
 */
router.post('/auth/refresh', refreshLimiter, async (req, res) => {
  const { refreshToken } = req.body as { refreshToken?: unknown };

  if (!refreshToken || typeof refreshToken !== 'string') {
    return res.status(400).json({
      success: false,
      error: 'Bad Request',
      message: 'refreshToken is required',
    });
  }

  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Invalid or expired refresh token',
    });
  }

  try {
    // Confirm the account still exists and is usable before minting a new token.
    const prisma = prismaService.getPrismaClient();
    const account =
      payload.type === 'consumer'
        ? await prisma.consumer.findUnique({ where: { id: payload.sub } })
        : payload.type === 'service_provider'
          ? await prisma.serviceProvider.findUnique({ where: { id: payload.sub } })
          : await prisma.supportAgent.findUnique({ where: { id: payload.sub } });

    if (!account) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Account no longer exists',
      });
    }

    if ('lockedUntil' in account && isAccountLocked(account.lockedUntil)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden',
        message: 'Account is temporarily locked. Please try again later.',
      });
    }

    const claims = {
      sub: account.id,
      type: payload.type,
      email: account.email,
      ...('contactNo' in account && account.contactNo ? { contactNo: account.contactNo } : {}),
    };

    return res.json({
      success: true,
      token: signAccessToken(claims),
      refreshToken: signRefreshToken(claims),
    });
  } catch (error) {
    logError('auth-refresh', error, {});
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Failed to refresh token. Please try again later.',
    });
  }
});

/**
 * Update the FCM token for the currently authenticated user.
 *
 * The token is only otherwise captured at sign-up/sign-in, which leaves two
 * gaps: it can be null right after install (before the OS grants notification
 * permission), and Firebase rotates it over the app's lifetime. Without this
 * endpoint the backend keeps a stale/absent token and pushes silently fail
 * (e.g. "No FCM token found for service_provider N"). The client calls this on
 * token refresh and on app start so the stored token stays current without a
 * full re-login.
 */
router.put('/auth/fcm-token', requireAuth, async (req, res) => {
  const { fcmToken } = req.body as { fcmToken?: unknown };

  if (!fcmToken || typeof fcmToken !== 'string' || !fcmToken.trim()) {
    return res.status(400).json({
      success: false,
      error: 'Bad Request',
      message: 'fcmToken is required',
    });
  }

  const auth = req.auth!;

  if (auth.type === 'support_agent') {
    return res.status(400).json({
      success: false,
      error: 'Bad Request',
      message: 'FCM tokens are not applicable to support agents',
    });
  }

  try {
    const prisma = prismaService.getPrismaClient();
    const data = { fcmToken: fcmToken.trim() };

    if (auth.type === 'consumer') {
      await prisma.consumer.update({ where: { id: auth.sub }, data });
    } else {
      await prisma.serviceProvider.update({ where: { id: auth.sub }, data });
    }

    return res.json({
      success: true,
      message: 'FCM token updated successfully',
    });
  } catch (error) {
    logError('auth-fcm-token', error, { userId: auth.sub, userType: auth.type });
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Failed to update FCM token. Please try again later.',
    });
  }
});

export default router;
