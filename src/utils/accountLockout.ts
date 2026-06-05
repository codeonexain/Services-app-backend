export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export function isAccountLocked(lockedUntil: Date | null | undefined): boolean {
  return lockedUntil != null && lockedUntil.getTime() > Date.now();
}

export function buildLockoutResponse(lockedUntil: Date) {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((lockedUntil.getTime() - Date.now()) / 1000),
  );
  const retryMinutes = Math.ceil(retryAfterSeconds / 60);
  return {
    status: 429 as const,
    body: {
      error: 'Account locked',
      message: `Too many failed sign-in attempts. Try again in ${retryMinutes} minute(s).`,
      lockedUntil: lockedUntil.toISOString(),
      retryAfterSeconds,
    },
  };
}

export function nextFailedLoginState(currentAttempts: number): {
  failedLoginAttempts: number;
  lockedUntil: Date | null;
} {
  const failedLoginAttempts = currentAttempts + 1;
  const lockedUntil =
    failedLoginAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
      ? new Date(Date.now() + LOCKOUT_DURATION_MS)
      : null;
  return { failedLoginAttempts, lockedUntil };
}

export function successfulLoginReset() {
  return { failedLoginAttempts: 0, lockedUntil: null };
}
