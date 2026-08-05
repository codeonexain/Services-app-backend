/**
 * Read a boolean sent by a client. JSON bodies give a real boolean, multipart
 * form data gives a string, so accept both. Returns null when the value is not
 * a recognisable boolean, letting callers report a validation error.
 */
export function parseBooleanFlag(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  }
  return null;
}
