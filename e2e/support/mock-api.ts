import { Page, Route } from '@playwright/test';

// ---------------------------------------------------------------------------
// Fixture types (the subset of the API payloads the webshop reads)
// ---------------------------------------------------------------------------

export interface MockUser {
  id: number;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  roles: string[];
  client: {
    id: number;
    name: string;
    code: string;
    isActive: boolean;
    isArchived: boolean;
    hasActiveDeliveryAddress: boolean;
    isClientAgent: boolean;
    purchaseLimit: number | null;
    amountSpent: number;
  };
}

export interface MockProduct {
  id: number;
  name: string;
  partNo: string;
  price: number;
  weight: string;
  inStock: boolean;
  shortDescription?: string;
  technicalDescription?: string;
  qtyStep?: number | null;
  quoteItemLimit?: number | null;
}

export interface MockManagedClient {
  id: number;
  name: string;
  code: string;
  email?: string;
  isActive: boolean;
  isArchived: boolean;
  hasActiveDeliveryAddress: boolean;
  purchaseLimit: string | null;
  amountSpent: string | null;
}

export interface MockAddress {
  id: number;
  street: string;
  city: string;
  postalCode: string;
  country: { id: number; name: string; code: string; taxType: { id: number; name: string; percent: string } | null };
  isBilling: boolean;
  isDelivery: boolean;
  isActive: boolean;
}

export interface MockReferenceType {
  id: number;
  name: string;
  isActive: boolean;
}

// ---------------------------------------------------------------------------
// Fixture data (obviously fake)
// ---------------------------------------------------------------------------

/** The signed-in user as GET /api/me returns it: a customer whose company can order. */
export const TEST_USER: MockUser = {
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

/** A customer whose company has no delivery address on file (orders cannot be placed). */
export const USER_WITHOUT_DELIVERY_ADDRESS: MockUser = {
  id: 8,
  email: 'noah.newcomer@example.test',
  username: 'noah.newcomer',
  firstName: 'Noah',
  lastName: 'Newcomer',
  roles: ['ROLE_CLIENT', 'ROLE_USER'],
  client: {
    id: 4,
    name: 'Example Startup Ltd',
    code: 'EXS-002',
    isActive: true,
    isArchived: false,
    hasActiveDeliveryAddress: false,
    isClientAgent: false,
    purchaseLimit: null,
    amountSpent: 0
  }
};

/** A client agent: orders on behalf of the customers the agent company manages. */
export const AGENT_USER: MockUser = {
  id: 9,
  email: 'alex.agent@example.test',
  username: 'alex.agent',
  firstName: 'Alex',
  lastName: 'Agent',
  roles: ['ROLE_USER_CLIENT_AGENT', 'ROLE_USER'],
  client: {
    id: 5,
    name: 'Example Agency SA',
    code: 'EXA-003',
    isActive: true,
    isArchived: false,
    hasActiveDeliveryAddress: true,
    isClientAgent: true,
    purchaseLimit: null,
    amountSpent: 0
  }
};

export const TEST_PASSWORD = 'Correct-Horse-1';

export const PRODUCT_BELT: MockProduct = {
  id: 101,
  name: 'Fixture Conveyor Belt',
  partNo: 'FX-10001',
  price: 100,
  weight: '1,5 kg',
  inStock: true,
  shortDescription: 'Conveyor belt used by the smoke tests.',
  technicalDescription: 'Length 2 m'
};

export const PRODUCT_BLADE: MockProduct = {
  id: 102,
  name: 'Fixture Cutter Blade',
  partNo: 'FX-10002',
  price: 40,
  weight: '0,5 kg',
  inStock: true,
  technicalDescription: 'Hardened steel'
};

export const PRODUCT_OUT_OF_STOCK: MockProduct = {
  id: 103,
  name: 'Fixture Heater Band',
  partNo: 'FX-10003',
  price: 75,
  weight: '0,3 kg',
  inStock: false,
  technicalDescription: '230 V'
};

export const TEST_PRODUCTS: MockProduct[] = [PRODUCT_BELT, PRODUCT_BLADE, PRODUCT_OUT_OF_STOCK];

export const CUSTOMER_PLASTICS: MockManagedClient = {
  id: 21,
  name: 'Fixture Plastics Ltd',
  code: 'FPL-021',
  email: 'orders@plastics.example.test',
  isActive: true,
  isArchived: false,
  hasActiveDeliveryAddress: true,
  purchaseLimit: null,
  amountSpent: '0.00'
};

export const CUSTOMER_POLYMERS: MockManagedClient = {
  id: 22,
  name: 'Fixture Polymers BV',
  code: 'FPO-022',
  email: 'orders@polymers.example.test',
  isActive: true,
  isArchived: false,
  hasActiveDeliveryAddress: true,
  purchaseLimit: null,
  amountSpent: '0.00'
};

export const TEST_MANAGED_CLIENTS: MockManagedClient[] = [CUSTOMER_PLASTICS, CUSTOMER_POLYMERS];

/** Prices a managed client pays, by client id and product id (the API applies them for `forClient`). */
export const TEST_CLIENT_PRICES: Record<number, Record<number, number>> = {
  [CUSTOMER_PLASTICS.id]: { [PRODUCT_BELT.id]: 90 },
  [CUSTOMER_POLYMERS.id]: { [PRODUCT_BLADE.id]: 36 }
};

const AUSTRIA = { id: 14, name: 'Austria', code: 'AT', taxType: { id: 1, name: 'VAT', percent: '20.00' } };
const NETHERLANDS = { id: 15, name: 'Netherlands', code: 'NL', taxType: null };

function billing(id: number, street: string, city: string, country: MockAddress['country']): MockAddress {
  return { id, street, city, postalCode: '0000', country, isBilling: true, isDelivery: false, isActive: true };
}

function delivery(id: number, street: string, city: string, country: MockAddress['country']): MockAddress {
  return { id, street, city, postalCode: '0000', country, isBilling: false, isDelivery: true, isActive: true };
}

/** Addresses by client id. The company of USER_WITHOUT_DELIVERY_ADDRESS has a billing address only. */
export const TEST_ADDRESSES: Record<number, MockAddress[]> = {
  [TEST_USER.client.id]: [
    billing(30, 'Invoice Street 1', 'Vienna', AUSTRIA),
    delivery(31, 'Warehouse Road 2', 'Linz', AUSTRIA)
  ],
  [USER_WITHOUT_DELIVERY_ADDRESS.client.id]: [billing(40, 'Office Lane 3', 'Graz', AUSTRIA)],
  [CUSTOMER_PLASTICS.id]: [
    billing(210, 'Ledger Street 4', 'Salzburg', AUSTRIA),
    delivery(211, 'Dock Street 5', 'Wels', AUSTRIA)
  ],
  [CUSTOMER_POLYMERS.id]: [
    billing(220, 'Canal Street 6', 'Utrecht', NETHERLANDS),
    delivery(221, 'Harbour Street 7', 'Rotterdam', NETHERLANDS)
  ]
};

export const TEST_PAYMENT_TYPES: MockReferenceType[] = [{ id: 2, name: 'Invoice', isActive: true }];
export const TEST_DELIVERY_TYPES: MockReferenceType[] = [{ id: 4, name: 'Standard delivery', isActive: true }];

/** Total shipping cost GET /api/v1/delivery-cost/calculate answers with. */
export const TEST_SHIPPING_COST = 12.5;

// ---------------------------------------------------------------------------
// Mock API
// ---------------------------------------------------------------------------

export interface MockApiOptions {
  /** The account that can sign in (with TEST_PASSWORD). Default: TEST_USER. */
  user?: MockUser;
  products?: MockProduct[];
  /** Per-client prices applied to product reads that carry `forClient`. */
  clientPrices?: Record<number, Record<number, number>>;
  /** GET /api/v1/agent/managed-clients. */
  managedClients?: MockManagedClient[];
  /** GET /api/v1/clients/{id}/addresses, by client id. */
  addresses?: Record<number, MockAddress[]>;
  paymentTypes?: MockReferenceType[];
  deliveryTypes?: MockReferenceType[];
  shippingCost?: number;
  /** GET /api/v1/orders: paged like the real API (`page`, `itemsPerPage`, `isDraft`). Default: none. */
  orders?: MockOrder[];
}

export interface MockOrder {
  id: number;
  orderNumber: string;
  status: string;
  isDraft: boolean;
  isArchived: boolean;
  totalAmount: number;
  totalQuantity: number;
  createdAt: string;
}

/** `count` submitted orders, ids 1 to `count`. */
export function mockOrders(count: number): MockOrder[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    orderNumber: `ORD-${String(index + 1).padStart(4, '0')}`,
    status: 'new',
    isDraft: false,
    isArchived: false,
    totalAmount: 100 + index,
    totalQuantity: 1,
    createdAt: '2026-03-05T12:00:00'
  }));
}

/** A request the app sent to the API (CORS preflights are not recorded). */
export interface CapturedRequest {
  method: string;
  /** Path without origin and query, e.g. `/api/v1/orders`. */
  path: string;
  query: URLSearchParams;
  /** Parsed JSON body, or null when the request has none. */
  body: unknown;
  headers: Record<string, string>;
}

export interface MockApi {
  /** Every API request so far, in the order it was sent. */
  readonly requests: CapturedRequest[];
  /** The recorded requests with this method whose path ends with `pathSuffix`. */
  sent(method: string, pathSuffix: string): CapturedRequest[];
  /**
   * Ends the session on the server side only, as an expired or revoked login does:
   * from now on every protected endpoint and the token refresh answer 401.
   */
  expireSession(): void;
}

function collection(member: unknown[], totalItems: number = member.length): { member: unknown[]; totalItems: number } {
  return { member, totalItems };
}

function productPayload(product: MockProduct, clientPrice?: number): Record<string, unknown> {
  return {
    '@id': `/api/v1/products/${product.id}`,
    '@type': 'Product',
    id: product.id,
    name: product.name,
    slug: product.partNo.toLowerCase(),
    partNo: product.partNo,
    shortDescription: product.shortDescription ?? '',
    unit: 'pcs',
    price: clientPrice ?? product.price,
    weight: product.weight,
    technicalDescription: product.technicalDescription ?? '',
    productGroupId: null,
    featuredImage: null,
    imageGallery: [],
    documents: [],
    qtyStep: product.qtyStep ?? null,
    quoteItemLimit: product.quoteItemLimit ?? null,
    hasDiscount: false,
    campaignDiscountPercent: 0,
    discountedPrice: null,
    inStock: product.inStock,
    isActive: true
  };
}

function referenceTypePayload(type: MockReferenceType): Record<string, unknown> {
  return { ...type, readyForShop: true, shortDescription: '', documents: [] };
}

/**
 * Answers every API request in the browser, so the tests run without a backend.
 *
 * The session mirrors the real one: it starts signed out, POST /api/login_check with the
 * test credentials answers 204 (the real backend sets HttpOnly cookies there) and from
 * then on GET /api/me returns the user. Without a session /api/me, the token refresh and
 * every /api/v1 endpoint answer 401. The shop endpoints answer from the fixtures (or the
 * given options); any other endpoint returns an empty collection.
 *
 * State lives in this call, so every test that calls mockApi starts fresh.
 */
export async function mockApi(page: Page, options: MockApiOptions = {}): Promise<MockApi> {
  const user = options.user ?? TEST_USER;
  const products = options.products ?? TEST_PRODUCTS;
  const clientPrices = options.clientPrices ?? TEST_CLIENT_PRICES;
  const managedClients = options.managedClients ?? TEST_MANAGED_CLIENTS;
  const addresses = options.addresses ?? TEST_ADDRESSES;
  const paymentTypes = options.paymentTypes ?? TEST_PAYMENT_TYPES;
  const deliveryTypes = options.deliveryTypes ?? TEST_DELIVERY_TYPES;
  const shippingCost = options.shippingCost ?? TEST_SHIPPING_COST;
  const orders = options.orders ?? [];

  let signedIn = false;
  let nextOrderId = 501;
  const requests: CapturedRequest[] = [];

  const orderPayload = (): Record<string, unknown> => {
    const id = nextOrderId++;
    return { '@id': `/api/v1/orders/${id}`, '@type': 'Order', id, orderNumber: `ORD-TEST-${id}`, status: 'new' };
  };

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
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
    const noContent = () => route.fulfill({ status: 204, headers });
    const unauthorized = () => json(401, { code: 401, message: 'JWT Token not found' });

    if (method === 'OPTIONS') {
      return noContent();
    }

    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      // Not JSON: the body stays null.
    }
    requests.push({ method, path, query: url.searchParams, body, headers: request.headers() });

    // Session endpoints

    if (path.endsWith('/api/login_check')) {
      const credentials = (body ?? {}) as { username?: string; password?: string };
      const valid =
        (credentials.username === user.email || credentials.username === user.username) &&
        credentials.password === TEST_PASSWORD;
      if (!valid) {
        return json(401, { code: 401, message: 'Invalid credentials.' });
      }
      signedIn = true;
      return noContent();
    }

    if (path.endsWith('/api/logout')) {
      signedIn = false;
      return noContent();
    }

    if (path.endsWith('/api/token/refresh')) {
      return signedIn ? noContent() : json(401, { code: 401, message: 'Missing refresh token' });
    }

    if (path.endsWith('/api/me')) {
      return signedIn ? json(200, user) : json(401, { message: 'Not authenticated' });
    }

    const resource = path.split('/api/v1/')[1];
    if (resource === undefined) {
      return json(200, collection([]));
    }
    if (!signedIn) {
      return unauthorized();
    }

    // Shop endpoints (resource is the path below /api/v1/)

    const priceFor = (product: MockProduct): number | undefined => {
      const forClient = Number(url.searchParams.get('forClient'));
      return clientPrices[forClient]?.[product.id];
    };

    if (method === 'GET' && resource === 'products') {
      const ids = url.searchParams.getAll('id[]').map(Number);
      const search = (url.searchParams.get('search') ?? '').toLowerCase();
      const matching = products
        .filter(product => ids.length === 0 || ids.includes(product.id))
        .filter(product => `${product.partNo} ${product.name}`.toLowerCase().includes(search));
      const itemsPerPage = Number(url.searchParams.get('itemsPerPage') ?? 30);
      const start = (Number(url.searchParams.get('page') ?? 1) - 1) * itemsPerPage;
      const pageItems = matching.slice(start, start + itemsPerPage);
      return json(200, collection(pageItems.map(product => productPayload(product, priceFor(product))), matching.length));
    }

    const productId = /^products\/(\d+)$/.exec(resource);
    if (method === 'GET' && productId) {
      const product = products.find(candidate => candidate.id === Number(productId[1]));
      return product
        ? json(200, productPayload(product, priceFor(product)))
        : json(404, { detail: 'Not Found' });
    }

    if (method === 'GET' && resource === 'agent/managed-clients') {
      return json(200, collection(managedClients));
    }

    const addressesOf = /^clients\/(\d+)\/addresses$/.exec(resource);
    if (method === 'GET' && addressesOf) {
      return json(200, collection(addresses[Number(addressesOf[1])] ?? []));
    }

    if (method === 'GET' && resource === 'payment_types') {
      return json(200, collection(paymentTypes.map(referenceTypePayload)));
    }

    if (method === 'GET' && resource === 'delivery_types') {
      return json(200, collection(deliveryTypes.map(referenceTypePayload)));
    }

    if (method === 'GET' && resource === 'delivery-cost/calculate') {
      return json(200, {
        deliveryCost: shippingCost,
        fuelSurchargeMultiplier: 1,
        fuelSurchargeCost: 0,
        packagingCost: 0,
        totalShippingCost: shippingCost,
        deliveryDays: 3
      });
    }

    if (method === 'GET' && resource === 'orders') {
      const isDraft = url.searchParams.get('isDraft');
      const matching = orders.filter(order => isDraft === null || String(order.isDraft) === isDraft);
      const page = Number(url.searchParams.get('page') ?? 1);
      // The API serves 30 items unless asked otherwise, and never more than 100.
      const itemsPerPage = Math.min(Number(url.searchParams.get('itemsPerPage') ?? 30), 100);
      const start = (page - 1) * itemsPerPage;
      const hasNext = start + itemsPerPage < matching.length;
      return json(200, {
        member: matching.slice(start, start + itemsPerPage).map(order => ({
          '@id': `/api/v1/orders/${order.id}`,
          '@type': 'Order',
          ...order,
          user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, roles: user.roles }
        })),
        totalItems: matching.length,
        view: {
          '@id': `/api/v1/orders?page=${page}`,
          '@type': 'PartialCollectionView',
          ...(hasNext ? { next: `/api/v1/orders?page=${page + 1}` } : {})
        }
      });
    }

    if (method === 'POST' && resource === 'orders') {
      return json(201, orderPayload());
    }

    if (method === 'POST' && resource === 'orders/checkout') {
      const groups = ((body ?? {}) as { groups?: unknown[] }).groups ?? [];
      return json(201, { checkoutReference: 'CHK-TEST-0001', orders: groups.map(() => orderPayload()) });
    }

    return json(200, collection([]));
  });

  return {
    requests,
    sent: (method, pathSuffix) =>
      requests.filter(captured => captured.method === method && captured.path.endsWith(pathSuffix)),
    expireSession: () => {
      signedIn = false;
    }
  };
}
