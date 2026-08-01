export type EmailValidation =
  | { ok: true; email: string }
  | { ok: false; message: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lowercase + trim for storage and lookups. */
export function toCanonicalEmail(raw: string): string {
  return String(raw).trim().toLowerCase();
}

export function validateEmail(raw: unknown): EmailValidation {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: false, message: 'Email is required' };
  }
  const email = toCanonicalEmail(String(raw));
  if (email.length > 254) {
    return { ok: false, message: 'Email is too long' };
  }
  if (!EMAIL_RE.test(email)) {
    return { ok: false, message: 'Please enter a valid email address' };
  }
  return { ok: true, email };
}
