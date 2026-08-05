/** Remove sensitive fields before sending user records to clients. */
export function omitPin<T extends Record<string, unknown>>(record: T): Omit<T, 'pin'> {
  const { pin: _pin, ...safe } = record;
  return safe;
}

export function sanitizeConsumer(record: Record<string, unknown>) {
  return omitPin(record);
}

/**
 * Who the payload is for. `public` is anyone browsing providers; `private` is
 * the provider looking at their own record, or an admin. Defaults to `public`
 * so a new call site errs towards withholding.
 */
export type ProviderAudience = 'public' | 'private';

export function sanitizeServiceProvider(
  record: Record<string, unknown>,
  audience: ProviderAudience = 'public'
): Record<string, unknown> {
  const { pin: _pin, cnicFrontPath, cnicBackPath, ...safe } = record;

  // A provider who opted out keeps their number out of public responses.
  // `showContactNo` itself stays on the payload so clients can tell "hidden on
  // purpose" apart from "never provided" and drop the call action accordingly.
  const showContactNo = safe.showContactNo !== false;
  if (audience === 'public' && !showContactNo) {
    delete safe.contactNo;
  }

  return {
    ...safe,
    showContactNo,
    hasCnicFront: Boolean(
      cnicFrontPath && String(cnicFrontPath).trim().length > 0
    ),
    hasCnicBack: Boolean(
      cnicBackPath && String(cnicBackPath).trim().length > 0
    ),
  };
}
