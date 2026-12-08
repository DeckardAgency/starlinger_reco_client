/**
 * Which requests the webshop renders on the server (server.ts).
 *
 * Angular's render engine keeps one entry per distinct path for the life of the
 * process, and every render runs the whole application, so anonymous requests for
 * random paths must not reach it: only the app's own top-level sections are rendered,
 * and no path longer than MAX_SSR_PATH_LENGTH. Everything else gets the client shell
 * with 404, where the app shows its own not-found page.
 */
export const SSR_SECTIONS: ReadonlySet<string> = new Set([
  '', 'login', 'forgot-password', 'reset-password', 'register', 'no-client',
  'admin', 'customer-admin', 'customer', 'dashboard', 'shop', '404',
]);

export const MAX_SSR_PATH_LENGTH = 512;

/** A render that takes longer is answered with the client shell instead. */
export const SSR_RENDER_TIMEOUT_MS = 10_000;

/** The engine is replaced after this many renders, which bounds its per-path memory. */
export const SSR_RENDERS_PER_ENGINE = 5_000;

export function shouldRenderOnServer(path: string): boolean {
  if (path.length > MAX_SSR_PATH_LENGTH) {
    return false;
  }
  const section = path.replace(/^\/+/, '').split('/')[0] ?? '';

  return SSR_SECTIONS.has(section);
}
