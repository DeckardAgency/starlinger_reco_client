import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { OrderLimitService } from '@core/services/http/order-limit.service';
import { AlertService } from '@core/services/alert.service';
import { LoggerService } from '@core/services/logger.service';
import { USER_ROLES } from '@core/models/auth.model';
import { Order, OrderItem } from '@core/models/order.model';
import { Product } from '@core/models/product.model';
import { CartService } from './cart.service';
import { OrderToCartResult, OrderToCartService } from './order-to-cart.service';

const PRODUCTS_URL = `${environment.apiBaseUrl}${environment.apiPath}/products`;

function apiProduct(id: number, overrides: Partial<Product> = {}): Product {
  return {
    '@id': `/api/v1/products/${id}`, '@type': 'Product', id, name: `Product ${id}`, slug: `p-${id}`, partNo: `P${id}`,
    shortDescription: '', unit: '', price: 10, weight: '1', technicalDescription: '', machineText: '', statistic: '',
    productGroupId: null, featuredImage: null, createdAt: '', updatedAt: '', imageGallery: [], documents: [],
    inStock: true, discountedPrice: null, hasDiscount: false, campaignDiscountPercent: 0, ...overrides
  };
}

/** An order line as GET /orders/{id} serves it; unitPrice is what was paid then. */
function orderLine(productId: number, quantity: number, client?: { id: number; name: string; code: string }): OrderItem {
  return {
    '@id': `/api/v1/order_items/${productId}`, '@type': 'OrderItem', id: productId,
    product: { '@id': `/api/v1/products/${productId}`, '@type': 'Product', id: productId, name: `Old name ${productId}`, partNo: `P${productId}`, weight: '1', price: 5 },
    quantity, unitPrice: 5, subtotal: 5 * quantity, createdAt: '', updatedAt: '',
    ...(client ? { onBehalfOfClient: client } : {})
  };
}

function order(items: OrderItem[]): Order {
  return { '@id': '/api/v1/orders/42', '@type': 'Order', id: 42, items } as Order;
}

const CLIENT_7 = { id: 7, name: 'Client 7', code: 'C7' };
const CLIENT_9 = { id: 9, name: 'Client 9', code: 'C9' };

describe('OrderToCartService (repeat order, draft to cart)', () => {
  let service: OrderToCartService;
  let cart: CartService;
  let httpMock: HttpTestingController;
  let alert: jasmine.SpyObj<AlertService>;
  let notification: jasmine.SpyObj<NotificationService>;
  let router: jasmine.SpyObj<Router>;
  let ensureLoaded: jasmine.Spy;
  /** What each company ordered in the last 14 days ('self' or the client id => product id => quantity). */
  let ordered: Record<string, Record<number, number>>;

  function setup(isAgent = false): void {
    ordered = {};
    alert = jasmine.createSpyObj<AlertService>('AlertService', ['warning', 'error']);
    alert.warning.and.resolveTo(true);
    alert.error.and.resolveTo(true);
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['success', 'warning', 'error']);
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    router.navigate.and.resolveTo(true);
    ensureLoaded = jasmine.createSpy('ensureLoaded').and.returnValue(of(undefined));
    const logger = jasmine.createSpyObj('LoggerService', ['createLogger']);
    logger.createLogger.and.returnValue(jasmine.createSpyObj('ScopedLogger', ['debug', 'info', 'warn', 'error']));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasRole: (role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT, sessionEnded$: EMPTY } },
        { provide: AgentClientSelectionService, useValue: { getSelectedClient: () => (isAgent ? CLIENT_9 : null), selectedClient$: of(null) } },
        { provide: NotificationService, useValue: notification },
        {
          provide: OrderLimitService,
          useValue: {
            ordered: (productId: number, clientId?: number) => ordered[clientId ? String(clientId) : 'self']?.[productId] ?? 0,
            ensureLoaded,
            load: () => undefined,
            clear: () => undefined
          }
        },
        { provide: AlertService, useValue: alert },
        { provide: Router, useValue: router },
        { provide: LoggerService, useValue: logger }
      ]
    });
    service = TestBed.inject(OrderToCartService);
    cart = TestBed.inject(CartService);
    httpMock = TestBed.inject(HttpTestingController);
  }

  function productsRequest(forClient: string | null = null): TestRequest {
    return httpMock.expectOne(r => r.url === PRODUCTS_URL && r.params.get('forClient') === forClient);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it("merges the order into the current cart at today's prices and confirms like the old shop", fakeAsync(() => {
    setup();
    cart.addItem({ id: 1, code: 'P1', name: 'Product 1', price: 10, image: '', isFavorite: false, group: '', inStock: true }, 2);
    let result: OrderToCartResult | null | undefined;

    service.addToCart(order([orderLine(1, 3), orderLine(2, 1)])).then(r => (result = r));
    const req = productsRequest();
    expect(req.request.params.getAll('id[]')).toEqual(['1', '2']);
    req.flush({ member: [apiProduct(1, { price: 11 }), apiProduct(2, { price: 4 })], totalItems: 2 });
    flushMicrotasks();

    expect(result).toEqual({ added: 2, failed: [] });
    expect(cart.cartItems().map(item => [item.id, item.quantity, item.product.price])).toEqual([
      ['cart-1-self', 5, 11],
      ['cart-2-self', 1, 4]
    ]);
    expect(ensureLoaded).toHaveBeenCalledOnceWith(undefined);
    expect(notification.success).toHaveBeenCalledOnceWith('Product/s have been added to cart.');
    expect(alert.warning).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
    expect(cart.isCartOpen()).toBeTrue();
  }));

  it('adds what it can and lists every line it skipped or reduced, with the reason', fakeAsync(() => {
    setup();
    ordered = { self: { 3: 8, 4: 2 } };
    // Already in the cart: 2 x P5, its whole limit.
    cart.addItem({ id: 5, code: 'P5', name: 'Product 5', price: 10, image: '', isFavorite: false, group: '', inStock: true, quoteItemLimit: 2 }, 2);
    let result: OrderToCartResult | null | undefined;

    service.addToCart(order([orderLine(1, 1), orderLine(2, 1), orderLine(3, 5), orderLine(4, 1), orderLine(5, 1), orderLine(6, 2)]))
      .then(r => (result = r));
    // 2 is inactive (left out), 6 out of stock, 3 has 2 of 10 left, 4 has nothing left.
    productsRequest().flush({
      member: [
        apiProduct(1), apiProduct(3, { quoteItemLimit: 10 }), apiProduct(4, { quoteItemLimit: 2 }),
        apiProduct(5, { quoteItemLimit: 2 }), apiProduct(6, { inStock: false })
      ],
      totalItems: 5
    });
    flushMicrotasks();

    expect(result).toEqual({
      added: 2,
      failed: [
        'Old name 2 - This product is not available any more',
        'Product 3 - Requested quantity is not available any more. Max quantity left to add is: 2',
        'Product 4 - Requested quantity is not available any more. Max quantity left to add is: 0',
        'Product 5 - You have already added max quantity',
        'Product 6 - This product is not available any more'
      ]
    });
    expect(cart.cartItems().map(item => [item.id, item.quantity])).toEqual([['cart-5-self', 2], ['cart-1-self', 1], ['cart-3-self', 2]]);
    expect(notification.success).not.toHaveBeenCalled();
    expect(alert.warning).toHaveBeenCalledOnceWith(
      'Product/s have been added to cart.\nFailed to add products:\n'
        + 'Old name 2 - This product is not available any more\n'
        + 'Product 3 - Requested quantity is not available any more. Max quantity left to add is: 2\n'
        + 'Product 4 - Requested quantity is not available any more. Max quantity left to add is: 0\n'
        + 'Product 5 - You have already added max quantity\n'
        + 'Product 6 - This product is not available any more',
      'Cart'
    );
    expect(router.navigate).toHaveBeenCalled();
  }));

  it('says it failed when nothing could be added', fakeAsync(() => {
    setup();

    service.addToCart(order([orderLine(2, 1)]));
    productsRequest().flush({ member: [], totalItems: 0 });
    flushMicrotasks();

    expect(alert.error).toHaveBeenCalledOnceWith('Failed to add products:\nOld name 2 - This product is not available any more', 'Failed');
    expect(cart.cartItems()).toEqual([]);
  }));

  it("puts an agent's lines on the customers they were ordered for, at those customers' prices", fakeAsync(() => {
    setup(true);
    let result: OrderToCartResult | null | undefined;

    service.addToCart(order([orderLine(1, 1, CLIENT_7), orderLine(1, 2, CLIENT_9), orderLine(2, 1)])).then(r => (result = r));
    productsRequest('7').flush({ member: [apiProduct(1, { price: 12 })], totalItems: 1 });
    productsRequest('9').flush({ member: [apiProduct(1, { price: 9 })], totalItems: 1 });
    flushMicrotasks();

    expect(ensureLoaded.calls.allArgs()).toEqual([[7], [9]]);
    expect(cart.cartItems().map(item => [item.id, item.clientId, item.clientName, item.product.price])).toEqual([
      ['cart-1-7', 7, 'Client 7', 12],
      ['cart-1-9', 9, 'Client 9', 9]
    ]);
    // A line without a customer: an agent company never orders for itself.
    expect(result?.failed).toEqual(['Old name 2 - Product is not available for your account']);
  }));

  it('reports the lines of a customer the agent may no longer order for', fakeAsync(() => {
    setup(true);
    let result: OrderToCartResult | null | undefined;

    service.addToCart(order([orderLine(1, 1, CLIENT_7)])).then(r => (result = r));
    productsRequest('7').flush({ detail: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    flushMicrotasks();

    expect(result).toEqual({ added: 0, failed: ['Old name 1 - Product is not available for your account'] });
  }));

  it('changes nothing and says so when the products cannot be loaded', fakeAsync(() => {
    setup();
    let result: OrderToCartResult | null | undefined;

    service.addToCart(order([orderLine(1, 1)])).then(r => (result = r));
    productsRequest().flush(null, { status: 500, statusText: 'Server Error' });
    flushMicrotasks();

    expect(result).toBeNull();
    expect(cart.cartItems()).toEqual([]);
    expect(notification.error).toHaveBeenCalledOnceWith('The products could not be added to the cart. Please try again.');
    expect(router.navigate).not.toHaveBeenCalled();
  }));
});
