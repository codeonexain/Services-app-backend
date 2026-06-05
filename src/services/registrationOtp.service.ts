import { OtpPurpose } from '@prisma/client';
import { prismaService } from './prisma.service';
import { contactNoWhereClause } from '../utils/contactNo';

const REGISTRATION_OTP_WINDOW_MS = 15 * 60 * 1000;

export async function assertRegistrationOtpVerified(contactNo: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const since = new Date(Date.now() - REGISTRATION_OTP_WINDOW_MS);
  const prisma = prismaService.getPrismaClient();

  const record = await prisma.otpCode.findFirst({
    where: {
      ...contactNoWhereClause(contactNo),
      purpose: OtpPurpose.GENERIC,
      consumedAt: { not: null, gte: since },
    },
    orderBy: { consumedAt: 'desc' },
  });

  if (!record) {
    return {
      ok: false,
      message: 'Phone number not verified. Complete OTP verification before registering.',
    };
  }

  return { ok: true };
}
