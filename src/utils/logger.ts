const SENSITIVE_KEYS = new Set([
  'pin',
  'newpin',
  'otpcode',
  'code',
  'authorization',
  'password',
  'cnic',
  'content',
]);

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEYS.has(key.toLowerCase())) {
    return '[REDACTED]';
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return redactObject(value as Record<string, unknown>);
  }
  return value;
}

export function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    out[key] = redactValue(key, value);
  }
  return out;
}

function writeLog(level: string, context: string, payload: Record<string, unknown>): void {
  console.log(
    JSON.stringify({
      level,
      context,
      timestamp: new Date().toISOString(),
      ...payload,
    }),
  );
}

export function logInfo(context: string, message: string, extra?: Record<string, unknown>): void {
  writeLog('info', context, { message, ...(extra ? redactObject(extra) : {}) });
}

export function logError(
  context: string,
  error: unknown,
  extra?: Record<string, unknown>,
): void {
  const payload: Record<string, unknown> = {
    message: error instanceof Error ? error.message : String(error),
    ...(extra ? redactObject(extra) : {}),
  };
  if (error instanceof Error && error.stack && process.env.NODE_ENV !== 'production') {
    payload.stack = error.stack;
  }
  writeLog('error', context, payload);
}
