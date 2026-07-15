import { Router, Request, Response } from 'express';
import axios from 'axios';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { prismaService } from '../services/prisma.service';
import { OtpPurpose } from '@prisma/client';
import {
  contactNoWhereClause,
  toCanonicalContactNo,
  validateContactNo,
} from '../utils/contactNo';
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
 * Reviewer test-account bypass for app-store review (Google Play / Apple).
 * When REVIEWER_TEST_PHONE + REVIEWER_TEST_OTP are set, OTP requests for that
 * one number use the fixed code and skip sending an SMS. Verification is
 * unchanged: the fixed code is stored (hashed) and checked via the normal path.
 *
 * Leave the env vars unset to disable entirely. Only enable while an app-store
 * review is in progress; remove/rotate afterwards. The number must still have a
 * real registered account for SIGN_IN to succeed.
 */
function reviewerOtpFor(canonicalContactNo: string): string | null {
  const testPhoneRaw = process.env.REVIEWER_TEST_PHONE;
  const testOtp = process.env.REVIEWER_TEST_OTP;
  if (!testPhoneRaw || !testOtp) {
    return null;
  }
  const testCanonical = toCanonicalContactNo(testPhoneRaw);
  return canonicalContactNo === testCanonical ? testOtp : null;
}

async function hashCode(code: string): Promise<string> {
  const saltRounds = 10;
  return bcrypt.hash(code, saltRounds);
}

// TEMPORARY: logs the plaintext OTP so it can be read from server logs while
// the app is in its testing phase. Will be removed later.
function logOtpForTesting(contactNo: string, purpose: OtpPurpose, code: string): void {
  console.log(`[OTP-TESTING] ${purpose} ${contactNo} -> ${code}`);
}

async function accountExistsForContact(contactNo: string): Promise<boolean> {
  const where = contactNoWhereClause(contactNo);
  const [existingAccount, existingConsumer] = await Promise.all([
    prisma.serviceProvider.findFirst({ where }),
    prisma.consumer.findFirst({ where }),
  ]);
  return Boolean(existingAccount || existingConsumer);
}

type ResolvedPurpose = { purpose: OtpPurpose } | { error: string };

/** Sign-up: omit purpose. Sign-in: SIGN_IN (legacy SP_SIGNIN / CONSUMER_SIGNIN accepted). */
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
  return { error: 'Invalid purpose. Omit purpose for registration, use SIGN_IN for sign-in, or PIN_RESET after pin-reset-request.' };
}

router.post('/otp/request', otpRequestLimiter, async (req: Request, res: Response) => {
  try {
    const { contactNo, purpose: rawPurpose, length = 6, ttlSeconds = 300 } = req.body as {
      contactNo?: string;
      purpose?: string;
      length?: number;
      ttlSeconds?: number;
    };

    if (!contactNo) {
      return res.status(400).json({ success: false, message: 'contactNo is required' });
    }
    const phoneCheck = validateContactNo(String(contactNo));
    if (!phoneCheck.ok) {
      return res.status(400).json({ success: false, message: phoneCheck.message });
    }
    const canonicalContactNo = phoneCheck.canonical;

    const resolved = resolveOtpPurpose(rawPurpose, false);
    if ('error' in resolved) {
      return res.status(400).json({ success: false, message: resolved.error });
    }
    const { purpose } = resolved;

    const safeLength = Math.min(Math.max(Number(length) || 6, 4), 8);
    const safeTtl = Math.min(Math.max(Number(ttlSeconds) || 300, 60), 900);
    const exists = await accountExistsForContact(canonicalContactNo);

    if (purpose === OtpPurpose.SIGN_IN) {
      if (!exists) {
        return res.status(404).json({
          success: false,
          message: 'No account found with this contact number',
        });
      }
    } else if (!exists) {
      // GENERIC — registration (no purpose in request body)
    } else {
      return res.status(409).json({
        success: false,
        message: 'Account with this contact number already exists',
      });
    }

    await prisma.otpCode.deleteMany({
      where: {
        ...contactNoWhereClause(canonicalContactNo),
        purpose,
        consumedAt: null,
      },
    });

    // Reviewer bypass: use the fixed code for the designated test number.
    const reviewerCode = reviewerOtpFor(canonicalContactNo);
    const isReviewer = reviewerCode !== null;
    const code = reviewerCode ?? generateNumericOtp(safeLength);
    logOtpForTesting(canonicalContactNo, purpose, code);
    const codeHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + safeTtl * 1000);

    const saved = await prisma.otpCode.create({
      data: {
        contactNo: canonicalContactNo,
        purpose,
        codeHash,
        expiresAt,
      },
    });

    let smsSent = false;
    let smsError = null;
    // Skip the SMS gateway entirely for the reviewer test number.
    if (!isReviewer) {
      const DEVICE_ID = process.env.TEXTBEE_DEVICE_ID;
      const API_KEY = process.env.TEXTBEE_API_KEY;
      try {
        const url = `https://api.textbee.dev/api/v1/gateway/devices/${DEVICE_ID}/send-sms`;
        await axios.post(
          url,
          { recipients: [canonicalContactNo], message: `Your OTP code is: ${code}` },
          { headers: { 'x-api-key': API_KEY } },
        );
        smsSent = true;
      } catch (err) {
        smsError = err instanceof Error ? err.message : 'Unknown error';
      }
    }

    const isDev = process.env.NODE_ENV === 'development';
    return res.status(201).json({
      success: true,
      message: 'OTP generated',
      smsSent,
      smsError,
      data: {
        id: saved.id,
        contactNo: saved.contactNo,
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
    const { contactNo, purpose: rawPurpose, code } = req.body as {
      contactNo?: string;
      purpose?: string;
      code?: string;
    };

    if (!contactNo || !code) {
      return res.status(400).json({ success: false, message: 'contactNo and code are required' });
    }

    const phoneCheck = validateContactNo(String(contactNo));
    if (!phoneCheck.ok) {
      return res.status(400).json({ success: false, message: phoneCheck.message });
    }
    const canonicalContactNo = phoneCheck.canonical;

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
        ...contactNoWhereClause(canonicalContactNo),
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
    const { contactNo, length = 6, ttlSeconds = 300 } = req.body as {
      contactNo?: string;
      length?: number;
      ttlSeconds?: number;
    };

    if (!contactNo) {
      return res.status(400).json({ success: false, message: 'contactNo is required' });
    }
    const phoneCheck = validateContactNo(String(contactNo));
    if (!phoneCheck.ok) {
      return res.status(400).json({ success: false, message: phoneCheck.message });
    }
    const canonicalContactNo = phoneCheck.canonical;

    const safeLength = Math.min(Math.max(Number(length) || 6, 4), 8);
    const safeTtl = Math.min(Math.max(Number(ttlSeconds) || 300, 60), 900);

    if (!(await accountExistsForContact(canonicalContactNo))) {
      return res.status(404).json({
        success: false,
        message: 'No account found with this contact number',
      });
    }

    await prisma.otpCode.deleteMany({
      where: {
        ...contactNoWhereClause(canonicalContactNo),
        purpose: OtpPurpose.PIN_RESET,
        consumedAt: null,
      },
    });

    const code = generateNumericOtp(safeLength);
    logOtpForTesting(canonicalContactNo, OtpPurpose.PIN_RESET, code);
    const codeHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + safeTtl * 1000);

    const saved = await prisma.otpCode.create({
      data: {
        contactNo: canonicalContactNo,
        purpose: OtpPurpose.PIN_RESET,
        codeHash,
        expiresAt,
      },
    });

    const DEVICE_ID = process.env.TEXTBEE_DEVICE_ID;
    const API_KEY = process.env.TEXTBEE_API_KEY;
    let smsSent = false;
    let smsError = null;
    try {
      const url = `https://api.textbee.dev/api/v1/gateway/devices/${DEVICE_ID}/send-sms`;
      await axios.post(
        url,
        { recipients: [canonicalContactNo], message: `Your PIN reset OTP code is: ${code}` },
        { headers: { 'x-api-key': API_KEY } },
      );
      smsSent = true;
    } catch (err) {
      smsError = err instanceof Error ? err.message : 'Unknown error';
    }

    const isDev = process.env.NODE_ENV === 'development';
    return res.status(201).json({
      success: true,
      message: 'PIN reset OTP generated',
      smsSent,
      smsError,
      data: {
        id: saved.id,
        contactNo: saved.contactNo,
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
