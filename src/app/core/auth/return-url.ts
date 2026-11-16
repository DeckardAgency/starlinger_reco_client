/** Where a user lands after signing in when no page was requested. */
export const DEFAULT_RETURN_URL = '/customer/dashboard';

/** Pages a signed-in user is never sent back to. */
const AUTH_PAGES = ['/login', '/forgot-password', '/reset-password', '/register'];

/**
 * A return URL is only followed when it is a path inside this application: one
 * leading slash, so neither an absolute nor a protocol-relative URL ("//host",
 * "/\host") can send the user to another site after login.
 */
export function isSafeReturnUrl(url: string | null | undefined): url is string {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.includes('\\')) {
    return false;
  }
  return !AUTH_PAGES.some(page => url === page || url.startsWith(`${page}?`) || url.startsWith(`${page}/`));
}
