const PHONE_INPUT_REGEX = /^\+?[0-9]{6,15}$/;

/** Strip to digits only (legacy helper). */
export function normalizeContactNo(raw: string): string {
  return String(raw).replace(/\D/g, '');
}

/** Canonical Pakistan E.164: +92 + last 10 digits. */
export function toCanonicalContactNo(raw: string): string {
  const digits = normalizeContactNo(raw);
  if (digits.length < 10) {
    return String(raw).trim();
  }
  return `+92${digits.slice(-10)}`;
}

export function contactNoWhereClause(contactNo: string) {
  return { contactNo: toCanonicalContactNo(contactNo) };
}

export function validateContactNo(
  raw: string,
): { ok: true; canonical: string } | { ok: false; message: string } {
  const trimmed = String(raw).trim();
  const forRegex = trimmed.replace(/[\s\-()]/g, '');
  if (!forRegex || !PHONE_INPUT_REGEX.test(forRegex)) {
    return {
      ok: false,
      message: 'contactNo must be 6-15 digits with optional + prefix',
    };
  }
  const digits = normalizeContactNo(forRegex);
  if (digits.length < 10) {
    return {
      ok: false,
      message: 'Please enter a valid contact number',
    };
  }
  return { ok: true, canonical: toCanonicalContactNo(forRegex) };
}
