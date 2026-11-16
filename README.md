# RECO webshop (customer application)

The customer-facing webshop of RECO, the Starlinger B2B spare parts shop. It is an
Angular 20 application rendered on the server (SSR) by a small Express server and
hydrated in the browser.

The application has no data of its own: it talks to the RECO backend API, which lives in
a separate repository. The admin application is a third, separate repository.

## Requirements

- Node.js 24 (see `.nvmrc`; with nvm: `nvm use`)
- npm (ships with Node)

## Local setup

```bash
npm ci
npm start
```

`npm start` runs `ng serve` with the `development` configuration and serves the
application at `http://localhost:4200/`.

### How the application reaches the API in development

API URLs are built as `environment.apiBaseUrl` + `/api/...`
(`src/environments/environment.ts`).

- As committed, `apiBaseUrl` is `http://localhost:8000`, so the browser calls the backend
  directly on that origin. The backend must be running there and must allow
  credentialed cross-origin requests from `http://localhost:4200`.
- The dev server also loads `proxy.conf.json`, which forwards `/api` on port 4200 to
  `https://127.0.0.1:8002`. The proxy only takes effect for relative URLs, that is when
  `apiBaseUrl` is set to an empty string. Adjust the proxy target to wherever your
  backend listens.

### Mock mode

Setting `useMocks: true` in `src/environments/environment.ts` runs the application
without a backend:

- an HTTP interceptor (`src/app/core/mocks/mock.interceptor.ts`, loaded lazily through
  `src/app/core/http/mock-http.providers.ts`) answers the API calls it knows from
  `src/app/core/mocks/mock-data.ts`; unknown calls are passed through and logged;
- the application starts already signed in as the placeholder user defined in
  `src/app/core/auth/dev-user.ts` (a customer of a made-up company). That account exists
  only in the source and on no server.

A second switch, `useDummyAuth: true`, makes the login form accept only the placeholder
credentials from `dev-user.ts` without calling the backend. No cookie is issued, so
requests to a real API are not authenticated.

Both switches are `false` in every committed environment file, and the `production` and
`staging` builds replace the mock wiring with an empty provider list
(`mock-http.providers.prod.ts`), so no mock code is part of a deployed bundle.

## Build configurations

`npm run build` runs `ng build`, whose default configuration is `production`.
Select another one with `npm run build -- --configuration <name>`.

| Configuration | Environment file | Purpose |
|---------------|------------------|---------|
| `development` | `src/environments/environment.ts` | Local work: no optimization, source maps, mock wiring available. Used by `npm start` and `npm run watch`. |
| `staging` | `src/environments/environment.staging.ts` | Optimized build for the deployed test server. Mock wiring removed. |
| `production` | `src/environments/environment.prod.ts` | Optimized build for the live host. Mock wiring removed. |

`staging` and `production` use the same budgets and output hashing and differ only in
the environment file. At the moment both environment files hold the same URLs.

The output directory is `dist/starlinger_inquiry_tool_client` for every configuration
(the project keeps this name in `angular.json`). It contains `browser/` (static files)
and `server/` (the SSR server, `server.mjs`).

## Running the SSR server

```bash
npm run build
npm run serve:ssr:starlinger_reco_client
```

The script runs `node dist/starlinger_inquiry_tool_client/server/server.mjs`. The server
(`server.ts`) serves the static files from `browser/` and renders every other route with
Angular. It reads these environment variables:

| Variable | Effect |
|----------|--------|
| `PORT` | Port to listen on. Default `4000`. |
| `APP_ORIGIN` | Canonical public origin of the webshop, for example `https://shop.example.com`. Used as the origin of the URL handed to the renderer, and its hostname is added to the hosts the renderer accepts (`localhost` and `127.0.0.1` are always accepted). |
| `API_ORIGIN` | Origin of the backend API, for example `https://api.example.com`. Pins `connect-src` and `img-src` of the Content-Security-Policy to that origin. |
| `NODE_ENV` | When `production`, the server logs a warning at start for each of `APP_ORIGIN` and `API_ORIGIN` that is missing. It does not refuse to start. |

Without `APP_ORIGIN` the render URL is built from the request's `Host` header, which
the client controls, and a request for a hostname the renderer does not accept is not
rendered on the server (the browser renders it instead). Without `API_ORIGIN` the policy
allows connections and images from any `https:` host. Set both in every deployment.

## Tests

Unit tests (Karma and Jasmine, headless Chrome):

```bash
npx ng test --watch=false --browsers=ChromeHeadless
```

`npm test` runs the same suite in watch mode.

End-to-end tests (Playwright, specs in `e2e/`):

```bash
npm run e2e
```

Playwright starts the dev server itself (`npm run start`) or reuses one that is already
running on port 4200. Related scripts: `e2e:ui`, `e2e:headed`, `e2e:debug`,
`e2e:codegen`, `e2e:report`. The specs stub the API with `page.route` and still sign in
by placing a token in `localStorage`, which the application does not read, so they need
updating before they can be relied on. CI does not run them.

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm audit --omit=dev --audit-level=high`,
the type check (`npx tsc --noEmit -p tsconfig.app.json`), the unit tests and a production
build, plus a secret scan.

## Project structure

```
server.ts            Express server: static files, SSR, security headers
src/environments/    One file per build configuration
src/app/
  app.routes.ts      All routes, lazy loaded per page
  app.config.ts      Providers: router, HTTP client and interceptors, hydration, idle logout
  core/              Application-wide singletons
    auth/            AuthService, AuthGuard, RoleGuard, AuthInterceptor, idle timeout
    guards/          Other route guards
    http/            Wiring of the development mock backend
    interceptors/    ForClientInterceptor (prices for an agent's selected customer)
    mocks/           Mock backend and its data (development only)
    models/          Interfaces for API resources and UI data
    services/        State services (cart, wishlist, budget, ...) and, in http/, one service per API resource
  features/          Pages
    login/, forgot-password/, reset-password/, register/, no-client/   Public pages
    customer/        Dashboard, shop (cart, checkout, product pages, wishlist), my-clients, support, documentation, settings
    customer-admin/  Company administrator area: orders, users, company, settings, support, documentation; the customer order pages reuse its orders components
    ui-kit-docs/     Component showcase at /ui-kit (development builds only)
  layout/            Sidebar, top bar, mobile menu, budget bar
  shared/            Components and pipes used by several features
  ui-kit/            Component library: atoms, molecules, organisms
  utils/             Small pure helpers (formatting, files, password policy)
```

## Conventions

**Authentication.** The backend sets the access and refresh tokens as HttpOnly cookies;
the application never sees or stores them. `AuthService` logs in through
`POST /api/login_check` and loads the user from `/api/me`. A copy of the user profile is
cached in `localStorage` so guards can decide synchronously after a reload; it is
re-validated against `/api/me` at start and is not a credential. During SSR there is no
session: the server renders as signed out and the browser resolves the session.

**Token refresh.** `AuthInterceptor` sends every request with credentials. On a `401`
it calls `POST /api/token/refresh` once and replays the failed request; requests that
fail while a refresh is running wait for it. If the refresh fails, the user is logged out
and, unless they are on a public page, sent to `/login`.

**Guards and roles.** `AuthGuard` protects `/customer` and `/customer-admin`. In the
browser it waits for the session check instead of redirecting on an unknown state; it
logs out users whose company is archived, sends users without a company to `/no-client`,
and turns away accounts that only hold `ROLE_FINANCE`. `RoleGuard` reads
`data.roles` of a route and redirects users without a matching role to their own start
page. Roles are defined in `src/app/core/models/auth.model.ts`: `ROLE_USER` (signed in,
nothing more), `ROLE_CLIENT`, `ROLE_CLIENT_ADMIN`, `ROLE_USER_CLIENT_AGENT`,
`ROLE_FINANCE` and `ROLE_ADMIN`. Whether a user sees the cart is decided in one place,
`canShop()` in the same file.

**Idle logout.** `IdleTimeoutService` signs the user out after 30 minutes without
activity. Tabs share one timestamp in `localStorage`, so activity in one tab keeps the
others alive and a logout in one tab ends all of them. An environment file may override
the duration with `idleTimeoutMs`.

**What a logout clears.** When a session ends (logout, failed refresh, idle timeout,
archived company) `AuthService` removes the cached profile and the keys listed in
`src/app/core/auth/session-storage-keys.ts`: the cart, the wishlist and an agent's
selected customer. The services holding that data in memory drop it by subscribing to
`AuthService.sessionEnded$`. A transient failure of `/api/me` (offline, 5xx) keeps the
cart.

**Password policy.** `src/app/utils/password-policy.ts` is the only place the rules are
written down on the client (at least 8 characters with an uppercase letter, a lowercase
letter and a digit). The reset, invitation and change-password forms all call
`validatePassword()` from it. The backend enforces the same rules.

**Components.** All components are standalone and use `ChangeDetectionStrategy.OnPush`;
most state is held in signals. With OnPush, a plain field changed outside a template event
needs a signal or `markForCheck()` to show up.

**API collections.** The API speaks JSON-LD. Collections arrive as
`{ member: [...], totalItems: n }`; `normalizeHydraCollection()` in
`src/app/core/models/api/hydra-api.model.ts` also accepts the `hydra:`-prefixed form.
Most HTTP services extend `BaseHttpService`.

**Import aliases.** `@core`, `@shared`, `@features`, `@models`, `@services`, `@utils`,
`@env` and `@app/ui-kit` are defined in `tsconfig.json`.

## Deployment notes

- The webshop runs as a Node process (`server.mjs`) that listens on plain HTTP. Put it
  behind a reverse proxy that terminates TLS and forwards `X-Forwarded-Proto`; the
  server sends `Strict-Transport-Security` only for requests that arrived over HTTPS.
- Security headers (Content-Security-Policy, `X-Frame-Options`, `Referrer-Policy` and
  others) are set in `server.ts`, not in the proxy. The policy allows no inline scripts;
  read the comment at the top of `server.ts` before changing hydration options.
- Set `APP_ORIGIN`, `API_ORIGIN`, `PORT` and `NODE_ENV=production` for the process.
- See `SECURITY.md` for how to report a vulnerability and for the rules on secrets and
  data in this repository.
