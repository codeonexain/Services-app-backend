import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { prismaService } from '../services/prisma.service';
import { OtpPurpose } from '@prisma/client';
import { validateEmail, toCanonicalEmail } from '../utils/email';
import { sendOtpEmail } from '../services/email.service';
import { otpRequestLimiter, otpVerifyLimiter } from '../middleware/rateLimiters';

const router = Router();
const prisma = prismaService.getPrismaClient();

const LEGACY_SIGN_IN_PURPOSES: OtpPurpose[] = [
  OtpPurpose.SP_SIGNIN,
  OtpPurpose.CONSUMER_SIGNIN,
];

function generateNumericOtp(length: number): string {
  const digits = '0123456789';
  let otp = '';
  for (let i = 0; i < length; i++) {
    const idx = crypto.randomInt(0, digits.length);
    otp += digits[idx];
  }
  return otp;
}

/**
 * Reviewer test-account bypass for app-store review.
 * When REVIEWER_TEST_EMAIL + REVIEWER_TEST_OTP are set, OTP requests for that
 * one email use the fixed code and skip SMTP. Leave unset to disable.
 */
function reviewerOtpFor(canonicalEmail: string): string | null {
  const testEmailRaw = process.env.REVIEWER_TEST_EMAIL;
  const testOtp = process.env.REVIEWER_TEST_OTP;
  if (!testEmailRaw || !testOtp) {
    return null;
  }
  return canonicalEmail === toCanonicalEmail(testEmailRaw) ? testOtp : null;
}

async function hashCode(code: string): Promise<string> {
  return bcrypt.hash(code, 10);
}

function logOtpForTesting(email: string, purpose: OtpPurpose, code: string): void {
  console.log(`[OTP-TESTING] ${purpose} ${email} -> ${code}`);
}

async function accountExistsForEmail(email: string): Promise<boolean> {
  const [existingAccount, existingConsumer] = await Promise.all([
    prisma.serviceProvider.findFirst({ where: { email } }),
    prisma.consumer.findFirst({ where: { email } }),
  ]);
  return Boolean(existingAccount || existingConsumer);
}

type ResolvedPurpose = { purpose: OtpPurpose } | { error: string };

function resolveOtpPurpose(raw: string | undefined, allowPinReset: boolean): ResolvedPurpose {
  if (raw === undefined || raw === null || raw === '') {
    return { purpose: OtpPurpose.GENERIC };
  }
  const purpose = String(raw) as OtpPurpose;
  if (purpose === OtpPurpose.PIN_RESET) {
    if (allowPinReset) {
      return { purpose: OtpPurpose.PIN_RESET };
    }
    return { error: 'Use POST /api/otp/pin-reset-request for PIN reset OTP' };
  }
  if (
    purpose === OtpPurpose.SIGN_IN ||
    purpose === OtpPurpose.SP_SIGNIN ||
    purpose === OtpPurpose.CONSUMER_SIGNIN
  ) {
    return { purpose: OtpPurpose.SIGN_IN };
  }
  if (purpose === OtpPurpose.GENERIC) {
    return { purpose: OtpPurpose.GENERIC };
  }
  return {
    error:
      'Invalid purpose. Omit purpose for registration, use SIGN_IN for sign-in, or PIN_RESET after pin-reset-request.',
  };
}

router.post('/otp/request', otpRequestLimiter, async (req: Request, res: Response) => {
  try {
    const { email: rawEmail, purpose: rawPurpose, length = 6, ttlSeconds = 300 } = req.body as {
      email?: string;
      purpose?: string;
      length?: number;
      ttlSeconds?: number;
    };

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
    const email = emailCheck.email;

    const resolved = resolveOtpPurpose(rawPurpose, false);
    if ('error' in resolved) {
      return res.status(400).json({ success: false, message: resolved.error });
    }
    const { purpose } = resolved;

    const safeLength = Math.min(Math.max(Number(length) || 6, 4), 8);
    const safeTtl = Math.min(Math.max(Number(ttlSeconds) || 300, 60), 900);
    const exists = await accountExistsForEmail(email);

    if (purpose === OtpPurpose.SIGN_IN) {
      if (!exists) {
        return res.status(404).json({
          success: false,
          message: 'No account found with this email',
        });
      }
    } else if (exists) {
      return res.status(409).json({
        success: false,
        message: 'Account with this email already exists',
      });
    }

    await prisma.otpCode.deleteMany({
      where: {
        email,
        purpose,
        consumedAt: null,
      },
    });

    const reviewerCode = reviewerOtpFor(email);
    const isReviewer = reviewerCode !== null;
    const code = reviewerCode ?? generateNumericOtp(safeLength);
    logOtpForTesting(email, purpose, code);
    const codeHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + safeTtl * 1000);

    const saved = await prisma.otpCode.create({
      data: {
        email,
        purpose,
        codeHash,
        expiresAt,
      },
    });

    let emailSent = false;
    let emailError: string | null = null;
    if (!isReviewer) {
      try {
        await sendOtpEmail(email, code, purpose);
        emailSent = true;
      } catch (err) {
        emailError = err instanceof Error ? err.message : 'Unknown error';
      }
    }

    const isDev = process.env.NODE_ENV === 'development';
    return res.status(201).json({
      success: true,
      message: 'OTP generated',
      emailSent,
      emailError,
      data: {
        id: saved.id,
        email: saved.email,
        purpose: saved.purpose,
        expiresAt: saved.expiresAt,
        code: isDev ? code : undefined,
      },
    });
  } catch (error) {
    console.error('Error requesting OTP:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/otp/verify', otpVerifyLimiter, async (req: Request, res: Response) => {
  try {
    const { email: rawEmail, purpose: rawPurpose, code } = req.body as {
      email?: string;
      purpose?: string;
      code?: string;
    };

    if (!code) {
      return res.status(400).json({ success: false, message: 'email and code are required' });
    }

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
    const email = emailCheck.email;

    const resolved = resolveOtpPurpose(rawPurpose, true);
    if ('error' in resolved) {
      return res.status(400).json({ success: false, message: resolved.error });
    }
    const { purpose } = resolved;

    const purposeFilter =
      purpose === OtpPurpose.SIGN_IN
        ? { in: [OtpPurpose.SIGN_IN, ...LEGACY_SIGN_IN_PURPOSES] }
        : purpose;

    const record = await prisma.otpCode.findFirst({
      where: {
        email,
        purpose: purposeFilter,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      return res.status(404).json({ success: false, message: 'No active OTP found' });
    }

    if (record.expiresAt.getTime() < Date.now()) {
      return res.status(400).json({ success: false, message: 'OTP expired' });
    }

    if (record.attempts >= 5) {
      return res.status(429).json({
        success: false,
        message: 'Too many failed attempts. Request a new OTP.',
      });
    }

    const isMatch = await bcrypt.compare(String(code), record.codeHash);
    const updatedAttempts = record.attempts + 1;

    if (!isMatch) {
      await prisma.otpCode.update({
        where: { id: record.id },
        data: { attempts: updatedAttempts },
      });
      return res.status(401).json({ success: false, message: 'Invalid OTP' });
    }

    await prisma.otpCode.update({
      where: { id: record.id },
      data: { consumedAt: new Date(), attempts: updatedAttempts },
    });

    return res.json({ success: true, message: 'OTP verified' });
  } catch (error) {
    console.error('Error verifying OTP:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/otp/pin-reset-request', otpRequestLimiter, async (req: Request, res: Response) => {
  try {
    const { email: rawEmail, length = 6, ttlSeconds = 300 } = req.body as {
      email?: string;
      length?: number;
      ttlSeconds?: number;
    };

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
    const email = emailCheck.email;

    const safeLength = Math.min(Math.max(Number(length) || 6, 4), 8);
    const safeTtl = Math.min(Math.max(Number(ttlSeconds) || 300, 60), 900);

    if (!(await accountExistsForEmail(email))) {
      return res.status(404).json({
        success: false,
        message: 'No account found with this email',
      });
    }

    await prisma.otpCode.deleteMany({
      where: {
        email,
        purpose: OtpPurpose.PIN_RESET,
        consumedAt: null,
      },
    });

    const reviewerCode = reviewerOtpFor(email);
    const isReviewer = reviewerCode !== null;
    const code = reviewerCode ?? generateNumericOtp(safeLength);
    logOtpForTesting(email, OtpPurpose.PIN_RESET, code);
    const codeHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + safeTtl * 1000);

    const saved = await prisma.otpCode.create({
      data: {
        email,
        purpose: OtpPurpose.PIN_RESET,
        codeHash,
        expiresAt,
      },
    });

    let emailSent = false;
    let emailError: string | null = null;
    if (!isReviewer) {
      try {
        await sendOtpEmail(email, code, OtpPurpose.PIN_RESET);
        emailSent = true;
      } catch (err) {
        emailError = err instanceof Error ? err.message : 'Unknown error';
      }
    }

    const isDev = process.env.NODE_ENV === 'development';
    return res.status(201).json({
      success: true,
      message: 'PIN reset OTP generated',
      emailSent,
      emailError,
      data: {
        id: saved.id,
        email: saved.email,
        purpose: saved.purpose,
        expiresAt: saved.expiresAt,
        code: isDev ? code : undefined,
      },
    });
  } catch (error) {
    console.error('Error requesting PIN reset OTP:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export { router as otpRoutes };
