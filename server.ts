import { APP_BASE_HREF } from '@angular/common';
import { CommonEngine } from '@angular/ssr/node';
import express, { NextFunction, Request, Response } from 'express';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import bootstrap from './src/main.server';
import { SSR_RENDERS_PER_ENGINE, SSR_RENDER_TIMEOUT_MS, shouldRenderOnServer } from './src/ssr-policy';

// Content-Security-Policy and companion hardening headers. The app loads no inline
// executable scripts, so script-src can stay 'self'. Angular hydration is enabled, but
// its state transfer is a non-executable <script type="application/json"> block, which
// script-src does not block. Do not add withEventReplay() to provideClientHydration
// without adding a nonce here: it injects an inline event-recording script that this
// policy would block. Component styles are injected as <style> tags, hence style-src
// needs 'unsafe-inline'. Google Fonts are allowed explicitly.
//
// API_ORIGIN pins connect-src and img-src to the exact backend origin (e.g.
// https://api.example.com) so the policy cannot be used to beacon to arbitrary hosts.
// When it is unset (local development), the policy falls back to the generic `https:`
// allowance. A production start without it logs a warning (see run()).
const API_ORIGIN = process.env['API_ORIGIN'];
const CONNECT_SRC = API_ORIGIN ? `'self' ${API_ORIGIN}` : "'self' https:";
const IMG_SRC = API_ORIGIN ? `'self' data: blob: ${API_ORIGIN}` : "'self' data: blob: https:";

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    `img-src ${IMG_SRC}`,
    `connect-src ${CONNECT_SRC}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

// TLS terminates at the reverse proxy in front of this app (which itself listens on plain
// HTTP), so the original scheme is only known from X-Forwarded-Proto. HSTS is sent on
// HTTPS requests only: browsers ignore it over plain HTTP, and local dev stays clean.
const HSTS_VALUE = 'max-age=31536000';

function isHttpsRequest(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-proto'];
  const proto = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

// The Express app is exported so that it can be used by serverless Functions.
export function app(): express.Express {
  const server = express();
  server.disable('x-powered-by');
  const serverDistFolder = dirname(fileURLToPath(import.meta.url));
  const browserDistFolder = resolve(serverDistFolder, '../browser');
  const indexHtml = join(serverDistFolder, 'index.server.html');
  // The client-only shell: what a path that is not rendered on the server gets.
  const csrIndexHtml = existsSync(join(browserDistFolder, 'index.csr.html'))
    ? join(browserDistFolder, 'index.csr.html')
    : join(browserDistFolder, 'index.html');

  // CommonEngine rejects render URLs whose hostname isn't allowlisted (falls back
  // to CSR otherwise). Allow local hosts plus the canonical deployment origin.
  const allowedHosts = ['localhost', '127.0.0.1'];
  const appOrigin = process.env['APP_ORIGIN'];
  if (appOrigin) {
    try {
      allowedHosts.push(new URL(appOrigin).hostname);
    } catch {
      console.warn(`[ssr] APP_ORIGIN is not a valid URL: ${appOrigin}`);
    }
  }
  // The engine keeps every rendered path in memory; a fresh one after
  // SSR_RENDERS_PER_ENGINE renders bounds that (see src/ssr-policy.ts).
  let commonEngine = new CommonEngine({ allowedHosts });
  let rendersOnEngine = 0;

  server.set('view engine', 'html');
  server.set('views', browserDistFolder);

  // Send security headers on every response.
  server.use((req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', HSTS_VALUE);
    }
    next();
  });

  // Serve static files from /browser. Angular's build output is content-hashed
  // (e.g. main-ABC12345.js) and safe to cache for a year; non-hashed files copied
  // from public/ (images, favicon, ...) get a shorter 7-day lifetime so they can
  // actually be updated.
  const CONTENT_HASH_RE = /-[A-Z0-9]{8}\./;
  server.get('**', express.static(browserDistFolder, {
    maxAge: '1y',
    index: 'index.html',
    setHeaders: (res, filePath) => {
      if (!CONTENT_HASH_RE.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      }
    },
  }));

  // The app's own sections use the Angular engine; any other path gets the client
  // shell with 404 (the app shows its not-found page) and never reaches the engine.
  server.get('**', (req, res, next) => {
    if (!shouldRenderOnServer(req.path)) {
      res.status(404).sendFile(csrIndexHtml);
      return;
    }

    const { protocol, originalUrl, baseUrl, headers } = req;

    // Prefer a configured, trusted origin over the client-supplied Host header, which
    // is attacker-controllable and could otherwise poison absolute URLs / caches.
    const origin = process.env['APP_ORIGIN'] ?? `${protocol}://${headers.host}`;

    if (++rendersOnEngine > SSR_RENDERS_PER_ENGINE) {
      commonEngine = new CommonEngine({ allowedHosts });
      rendersOnEngine = 1;
    }

    // A render that hangs must not hold the request: the client shell answers instead.
    let answered = false;
    const timer = setTimeout(() => {
      answered = true;
      console.warn(`[ssr] Render of ${req.path} took longer than ${SSR_RENDER_TIMEOUT_MS} ms; sent the client shell`);
      res.sendFile(csrIndexHtml);
    }, SSR_RENDER_TIMEOUT_MS);

    commonEngine
      .render({
        bootstrap,
        documentFilePath: indexHtml,
        url: `${origin}${originalUrl}`,
        publicPath: browserDistFolder,
        providers: [{ provide: APP_BASE_HREF, useValue: baseUrl }],
      })
      .then((html) => {
        clearTimeout(timer);
        if (!answered) {
          res.send(html);
        }
      })
      .catch((err) => {
        clearTimeout(timer);
        if (!answered) {
          next(err);
        }
      });
  });

  // Final error handler (must stay last, and keep its four arguments, which is how
  // Express recognises it). The error is logged server-side only; the client always gets
  // the same generic body, never a stack trace, whatever NODE_ENV is.
  server.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    // The path only: query strings can carry reset and invitation tokens.
    console.error(`[ssr] Unhandled error for ${req.method} ${req.path}:`, err);
    if (res.headersSent) {
      // Too late for a clean response; let Express abort the connection.
      next(err);
      return;
    }
    res.status(500).type('text/plain').send('Internal Server Error');
  });

  return server;
}

function run(): void {
  const port = process.env['PORT'] || 4000;

  // Fail loudly (but don't crash) if deployment configuration is missing in production.
  if (process.env['NODE_ENV'] === 'production') {
    // Without it the SSR URL silently falls back to the untrusted, spoofable Host header.
    if (!process.env['APP_ORIGIN']) {
      console.warn(
        '[security] APP_ORIGIN is not set: SSR will fall back to the untrusted Host header. ' +
        'Set APP_ORIGIN to this deployment\'s canonical origin (e.g. https://shop.example.com).'
      );
    }
    // Without it the CSP allows connections and images to ANY https: host.
    if (!API_ORIGIN) {
      console.warn(
        '[security] API_ORIGIN is not set: the Content-Security-Policy falls back to allowing ' +
        'connect-src/img-src for any https: host. Set API_ORIGIN to the backend origin ' +
        '(e.g. https://api.example.com) to pin the policy to it.'
      );
    }
  }

  const server = app();
  server.listen(port, () => {
    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

run();
