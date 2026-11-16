/**
 * Message for a failed API call: the reason the API gives for a rejected request
 * (4xx: the validation messages, else `detail`), otherwise the fallback. Server
 * and network errors carry nothing a user can act on.
 */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const e = error as {
    status?: number;
    error?: { detail?: unknown; violations?: { message?: unknown }[] } | null;
  } | null;
  if (typeof e?.status !== 'number' || e.status < 400 || e.status >= 500) {
    return fallback;
  }

  const violations = (e.error?.violations ?? [])
    .map(violation => violation.message)
    .filter((message): message is string => typeof message === 'string' && message.trim() !== '');
  if (violations.length > 0) {
    return violations.join(' ');
  }
  const detail = e.error?.detail;
  return typeof detail === 'string' && detail.trim() ? detail : fallback;
}
