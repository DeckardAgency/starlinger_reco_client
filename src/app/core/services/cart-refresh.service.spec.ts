import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY, of } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { OrderLimitService } from '@core/services/http/order-limit.service';
import { AlertService } from '@core/services/alert.service';
import { LoggerService } from '@core/services/logger.service';
import { USER_ROLES } from '@core/models/auth.model';
import { Product } from '@core/models/product.model';
import { ShopProduct } from '@core/models/shop-product.model';
import { CartItem, CartService } from './cart.service';
import { CART_CHANGED_TITLE, CartRefreshResult, CartRefreshService } from './cart-refresh.service';

const PRODUCTS_URL = `${environment.apiBaseUrl}${environment.apiPath}/products`;

function shopProduct(id: number, overrides: Partial<ShopProduct> = {}): ShopProduct {
  return {
    id, code: `P${id}`, name: `Product ${id}`, price: 10, discountedPrice: 10, image: '', isFavorite: false,
    group: '', inStock: true, qtyStep: null, weight: '1', ...overrides
  };
}

function apiProduct(id: number, overrides: Partial<Product> = {}): Product {
  return {
    '@id': `/api/v1/products/${id}`, '@type': 'Product', id, name: `Product ${id}`, slug: `p-${id}`, partNo: `P${id}`,
    shortDescription: '', unit: '', price: 10, weight: '1', technicalDescription: '', machineText: '', statistic: '',
    productGroupId: null, featuredImage: null, createdAt: '', updatedAt: '', imageGallery: [], documents: [],
    inStock: true, discountedPrice: null, hasDiscount: false, campaignDiscountPercent: 0, ...overrides
  };
}

function line(product: ShopProduct, quantity: number, clientId?: number): CartItem {
  return {
    id: `cart-${product.id}-${clientId ?? 'self'}`, product, quantity, isFavorite: false, discountPercent: 0,
    ...(clientId ? { clientId, clientName: `Client ${clientId}`, clientCode: `C${clientId}` } : {})
  };
}

describe('CartRefreshService', () => {
  let service: CartRefreshService;
  let cart: CartService;
  let httpMock: HttpTestingController;
  let alert: jasmine.SpyObj<AlertService>;

  function setup(lines: CartItem[], isAgent = false): void {
    localStorage.setItem('cart_items', JSON.stringify({ key: '11111111-2222-4333-8444-555555555555', items: lines }));
    alert = jasmine.createSpyObj<AlertService>('AlertService', ['show']);
    alert.show.and.resolveTo(true);
    const logger = jasmine.createSpyObj('LoggerService', ['createLogger']);
    logger.createLogger.and.returnValue(jasmine.createSpyObj('ScopedLogger', ['debug', 'info', 'warn', 'error']));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasRole: (role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT, sessionEnded$: EMPTY } },
        { provide: AgentClientSelectionService, useValue: { getSelectedClient: () => null, selectedClient$: of(null) } },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['warning', 'success']) },
        { provide: OrderLimitService, useValue: { ordered: () => 0, load: () => undefined, clear: () => undefined } },
        { provide: AlertService, useValue: alert },
        { provide: LoggerService, useValue: logger }
      ]
    });
    service = TestBed.inject(CartRefreshService);
    cart = TestBed.inject(CartService);
    httpMock = TestBed.inject(HttpTestingController);
  }

  function productsRequest(forClient: string | null = null): TestRequest {
    return httpMock.expectOne(r => r.url === PRODUCTS_URL && r.params.get('forClient') === forClient);
  }

  function run(): CartRefreshResult | null | undefined {
    let result: CartRefreshResult | null | undefined;
    service.refresh().subscribe(r => (result = r));
    return result;
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  describe('reloading the products', () => {
    it("puts today's products into the cart and names every changed price", () => {
      setup([line(shopProduct(1, { price: 0.64, discountedPrice: 0.64 }), 3), line(shopProduct(2), 1)]);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      const req = productsRequest();
      expect(req.request.params.getAll('id[]')).toEqual(['1', '2']);
      expect(req.request.params.get('itemsPerPage')).toBe('100');
      req.flush({ member: [apiProduct(1, { price: 0.7 }), apiProduct(2)], totalItems: 2 });

      expect(result).toEqual({ priceChanges: ['Price of P1 changed from € 0,64 to € 0,70'], unavailable: [], weightChanged: false });
      expect(cart.cartItems().map(item => [item.product.price, item.quantity])).toEqual([[0.7, 3], [10, 1]]);
      expect(cart.cartKey()).toBe('11111111-2222-4333-8444-555555555555');
    });

    it("compares the price the customer pays: the client's discounted price", () => {
      setup([line(shopProduct(1, { price: 100, discountedPrice: 90, discountPercent: 10 }), 1)]);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      productsRequest().flush({
        member: [apiProduct(1, { price: 100, discountedPrice: 85, hasDiscount: true, campaignDiscountPercent: 15 })],
        totalItems: 1
      });

      expect(result?.priceChanges).toEqual(['Price of P1 changed from € 90,00 to € 85,00']);
      expect(cart.cartItems()[0].product.discountedPrice).toBe(85);
      expect(cart.cartItems()[0].discountPercent).toBe(15);
    });

    it("prices an agent's lines for the customer each line is for", () => {
      setup([line(shopProduct(1), 1, 7), line(shopProduct(1), 2, 9), line(shopProduct(2), 1, 9)], true);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      const for7 = productsRequest('7');
      const for9 = productsRequest('9');
      expect(for7.request.params.getAll('id[]')).toEqual(['1']);
      expect(for9.request.params.getAll('id[]')).toEqual(['1', '2']);
      for7.flush({ member: [apiProduct(1, { price: 12 })], totalItems: 1 });
      for9.flush({ member: [apiProduct(1), apiProduct(2)], totalItems: 2 });

      expect(result?.priceChanges).toEqual(['Price of P1 changed from € 10,00 to € 12,00']);
      expect(cart.cartItems().map(item => item.product.price)).toEqual([12, 10, 10]);
    });

    it('reports lines whose product is gone or out of stock, and marks them', () => {
      setup([line(shopProduct(1), 1), line(shopProduct(2), 1), line(shopProduct(3), 1)]);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      // 2 is inactive (the API leaves it out), 3 is out of stock.
      productsRequest().flush({ member: [apiProduct(1), apiProduct(3, { inStock: false })], totalItems: 2 });

      expect(result?.unavailable.map(item => item.id)).toEqual(['cart-2-self', 'cart-3-self']);
      expect(cart.cartItems().map(item => item.product.inStock)).toEqual([true, false, false]);
      expect(cart.cartItems()[1].product.name).toBe('Product 2');
    });

    it('treats the lines of a customer the agent may no longer order for as unavailable', () => {
      setup([line(shopProduct(1), 1, 7)], true);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      productsRequest('7').flush({ detail: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });

      expect(result?.unavailable.map(item => item.id)).toEqual(['cart-1-7']);
    });

    it('leaves the cart alone when the products cannot be loaded', () => {
      setup([line(shopProduct(1), 1)]);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      productsRequest().flush(null, { status: 500, statusText: 'Server Error' });

      expect(result).toBeNull();
      expect(cart.cartItems()[0].product.inStock).toBeTrue();
    });

    it('notices a product that weighs something else now', () => {
      setup([line(shopProduct(1, { weight: '1' }), 1)]);
      let result: CartRefreshResult | null | undefined;
      service.refresh().subscribe(r => (result = r));

      productsRequest().flush({ member: [apiProduct(1, { weight: '2' })], totalItems: 1 });

      expect(result).toEqual({ priceChanges: [], unavailable: [], weightChanged: true });
    });

    it('asks nothing for an empty cart', () => {
      setup([]);

      expect(run()).toEqual({ priceChanges: [], unavailable: [], weightChanged: false });
      httpMock.expectNone(PRODUCTS_URL);
    });

    it('asks in pages of 100 products', () => {
      setup(Array.from({ length: 150 }, (_, i) => line(shopProduct(i + 1), 1)));
      service.refresh().subscribe();

      const pages = httpMock.match(r => r.url === PRODUCTS_URL);
      expect(pages.map(page => page.request.params.getAll('id[]')!.length)).toEqual([100, 50]);
      pages.forEach((page, i) => page.flush({
        member: page.request.params.getAll('id[]')!.map(id => apiProduct(Number(id))),
        totalItems: i === 0 ? 100 : 50
      }));
    });
  });

  describe('showing the changes', () => {
    it("lists the reason and the changed prices under the old shop's heading", async () => {
      setup([line(shopProduct(1), 1)]);

      const removed = await service.review(
        { priceChanges: ['Price of P1 changed from € 0,64 to € 0,70'], unavailable: [], weightChanged: false },
        'Your cart has been changed. Please review it before payment.'
      );

      expect(removed).toBeFalse();
      expect(alert.show).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        title: CART_CHANGED_TITLE,
        message: 'Your cart has been changed. Please review it before payment.\nPrice of P1 changed from € 0,64 to € 0,70',
        buttons: [{ text: 'OK', type: 'primary', value: true }]
      }));
    });

    it('shows nothing when nothing changed', async () => {
      setup([line(shopProduct(1), 1)]);

      await service.review({ priceChanges: [], unavailable: [], weightChanged: true });
      await service.review(null);

      expect(alert.show).not.toHaveBeenCalled();
    });

    it('removes the unavailable lines on "Remove and continue"', async () => {
      const gone = line(shopProduct(2, { name: 'Filter disc' }), 1);
      setup([line(shopProduct(1), 1), gone, line(shopProduct(3, { name: 'Seal' }), 1)]);

      const removed = await service.review({ priceChanges: [], unavailable: [gone, cart.cartItems()[2]], weightChanged: false });

      expect(removed).toBeTrue();
      expect(alert.show).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        message: 'These products are no longer available and will be removed from your cart: Filter disc, Seal',
        buttons: [
          { text: 'Cancel', type: 'secondary', value: false },
          { text: 'Remove and continue', type: 'primary', value: true }
        ]
      }));
      expect(cart.cartItems().map(item => item.id)).toEqual(['cart-1-self']);
    });

    it('keeps them on "Cancel"', async () => {
      const gone = line(shopProduct(2), 1);
      setup([line(shopProduct(1), 1), gone]);
      alert.show.and.resolveTo(false);

      expect(await service.review({ priceChanges: [], unavailable: [gone], weightChanged: false })).toBeFalse();
      expect(cart.cartItems().length).toBe(2);
    });

    it('marks the products the API named as no longer available and offers to remove them', async () => {
      setup([line(shopProduct(1), 1), line(shopProduct(2), 1)]);

      expect(await service.reviewUnavailable([2])).toBeTrue();
      expect(cart.cartItems().map(item => item.id)).toEqual(['cart-1-self']);

      alert.show.calls.reset();
      expect(await service.reviewUnavailable([99])).toBeFalse();
      expect(alert.show).not.toHaveBeenCalled();
    });
  });
});
