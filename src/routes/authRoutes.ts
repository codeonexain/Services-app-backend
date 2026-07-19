import express from 'express';
import { prismaService } from '../services/prisma.service';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt';
import { refreshLimiter } from '../middleware/rateLimiters';
import { isAccountLocked } from '../utils/accountLockout';
import { logError } from '../utils/logger';

const router = express.Router();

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
        : await prisma.serviceProvider.findUnique({ where: { id: payload.sub } });

    if (!account) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Account no longer exists',
      });
    }

    if (isAccountLocked(account.lockedUntil)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden',
        message: 'Account is temporarily locked. Please try again later.',
      });
    }

    const claims = {
      sub: account.id,
      type: payload.type,
      contactNo: account.contactNo,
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

export default router;
