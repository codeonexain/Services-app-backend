import { prismaService } from '../services/prisma.service';

export type LoginUserType = 'consumer' | 'service_provider';

export async function recordLoginAttempt(params: {
  userType: LoginUserType;
  success: boolean;
  userId?: number | null;
  email?: string | null;
  contactNo?: string | null;
}): Promise<void> {
  try {
    await prismaService.getPrismaClient().loginAttempt.create({
      data: {
        userType: params.userType,
        success: params.success,
        userId: params.userId ?? null,
        email: params.email ?? null,
        contactNo: params.contactNo ?? null,
      },
    });
  } catch (error) {
    console.error('Failed to record login attempt:', error);
  }
}
