export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
export const GENERIC_LOGIN_ERROR_MESSAGE = 'An error occurred. Please try again.';

/**
 * The message shown for a failed login, most specific first: a 401 is always
 * wrong credentials; a client error may carry a reason in its `detail` (rate
 * limit); AuthService throws plain errors with a reason (archived company).
 * Network failures and server errors get the generic message: their own text is
 * technical ("Http failure response for <URL>") and means nothing to the user.
 */
export function resolveLoginError(error: unknown): string {
  const e = error as { status?: unknown; error?: { detail?: unknown } | null; message?: unknown } | null;
  const status = typeof e?.status === 'number' ? e.status : null;

  if (status === 401) {
    return INVALID_CREDENTIALS_MESSAGE;
  }
  if (status !== null && (status === 0 || status >= 500)) {
    return GENERIC_LOGIN_ERROR_MESSAGE;
  }
  const detail = e?.error?.detail;
  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }
  const message = e?.message;
  if (status === null && typeof message === 'string' && message.trim()) {
    return message;
  }
  return GENERIC_LOGIN_ERROR_MESSAGE;
}
