import { OtpPurpose } from '@prisma/client';
import { prismaService } from './prisma.service';
import { toCanonicalEmail } from '../utils/email';

const REGISTRATION_OTP_WINDOW_MS = 15 * 60 * 1000;

export async function assertRegistrationOtpVerified(
  email: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const canonicalEmail = toCanonicalEmail(email);
  const since = new Date(Date.now() - REGISTRATION_OTP_WINDOW_MS);
  const prisma = prismaService.getPrismaClient();

  const record = await prisma.otpCode.findFirst({
    where: {
      email: canonicalEmail,
      purpose: OtpPurpose.GENERIC,
      consumedAt: { not: null, gte: since },
    },
    orderBy: { consumedAt: 'desc' },
  });

  if (!record) {
    return {
      ok: false,
      message: 'Email not verified. Complete OTP verification before registering.',
    };
  }

  return { ok: true };
}
