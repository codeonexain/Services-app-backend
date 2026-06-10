/** Remove sensitive fields before sending user records to clients. */
export function omitPin<T extends Record<string, unknown>>(record: T): Omit<T, 'pin'> {
  const { pin: _pin, ...safe } = record;
  return safe;
}

export function sanitizeConsumer(record: Record<string, unknown>) {
  return omitPin(record);
}

export function sanitizeServiceProvider(record: Record<string, unknown>) {
  const { cnicFrontPath: _cnicFront, cnicBackPath: _cnicBack, ...safe } =
    omitPin(record);
  return safe;
}
