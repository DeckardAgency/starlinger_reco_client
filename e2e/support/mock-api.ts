import { Page, Route } from '@playwright/test';

/** The signed-in user as GET /api/me returns it. */
export const TEST_USER = {
  id: 7,
  email: 'jane.buyer@example.test',
  username: 'jane.buyer',
  firstName: 'Jane',
  lastName: 'Buyer',
  roles: ['ROLE_CLIENT', 'ROLE_USER'],
  client: {
    id: 3,
    name: 'Example Recycling GmbH',
    code: 'EXR-001',
    isActive: true,
    isArchived: false,
    hasActiveDeliveryAddress: true,
    isClientAgent: false,
    purchaseLimit: null,
    amountSpent: 0
  }
};

export const TEST_PASSWORD = 'Correct-Horse-1';

const EMPTY_COLLECTION = { member: [], totalItems: 0 };

/**
 * Answers every API request in the browser, so the tests run without a backend.
 *
 * The session mirrors the real one: it starts signed out, POST /api/login_check with the
 * test credentials answers 204 (the real backend sets HttpOnly cookies there) and from
 * then on GET /api/me returns the user. Every other endpoint returns an empty collection.
 */
export async function mockApi(page: Page): Promise<void> {
  let signedIn = false;

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // The app may call the API on another origin (environment.apiBaseUrl), so the
    // answers carry the headers a credentialed cross-origin request needs.
    const headers = {
      'Access-Control-Allow-Origin': request.headers()['origin'] ?? 'http://localhost:4200',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type, accept',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS'
    };
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, headers, contentType: 'application/ld+json', body: JSON.stringify(body) });

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers });
    }

    if (path.endsWith('/api/login_check')) {
      const credentials = request.postDataJSON() as { username?: string; password?: string };
      const valid =
        (credentials.username === TEST_USER.email || credentials.username === TEST_USER.username) &&
        credentials.password === TEST_PASSWORD;
      if (!valid) {
        return json(401, { code: 401, message: 'Invalid credentials.' });
      }
      signedIn = true;
      return route.fulfill({ status: 204, headers });
    }

    if (path.endsWith('/api/me')) {
      return signedIn ? json(200, TEST_USER) : json(401, { message: 'Not authenticated' });
    }

    if (path.endsWith('/api/token/refresh')) {
      return signedIn ? route.fulfill({ status: 204, headers }) : json(401, { code: 401, message: 'Missing refresh token' });
    }

    if (path.endsWith('/api/logout')) {
      signedIn = false;
      return route.fulfill({ status: 204, headers });
    }

    return json(200, EMPTY_COLLECTION);
  });
}
