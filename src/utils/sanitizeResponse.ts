/** Remove sensitive fields before sending user records to clients. */
export function omitPin<T extends Record<string, unknown>>(record: T): Omit<T, 'pin'> {
  const { pin: _pin, ...safe } = record;
  return safe;
}

export function sanitizeConsumer(record: Record<string, unknown>) {
  return omitPin(record);
}

export function sanitizeServiceProvider(
  record: Record<string, unknown>
): Record<string, unknown> {
  const { pin: _pin, cnicFrontPath, cnicBackPath, ...safe } = record;
  return {
    ...safe,
    hasCnicFront: Boolean(
      cnicFrontPath && String(cnicFrontPath).trim().length > 0
    ),
    hasCnicBack: Boolean(
      cnicBackPath && String(cnicBackPath).trim().length > 0
    ),
  };
}
