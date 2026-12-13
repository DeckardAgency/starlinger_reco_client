import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { CheckoutComponent } from './checkout.component';
import { AuthService } from '@core/auth/auth.service';
import { CartItem, CartService } from '@core/services/cart.service';
import { CART_CHANGED_MESSAGE, CartRefreshResult, CartRefreshService } from '@core/services/cart-refresh.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { BudgetService } from '@core/services/budget.service';
import { NotificationService } from '@core/services/notification.service';
import { AddressService } from '@core/services/http/address.service';
import { LoggerService } from '@core/services/logger.service';
import { USER_ROLES, User } from '@core/models/auth.model';
import { ClientAddress } from '@core/models/client.model';
import { ShopProduct } from '@core/models/shop-product.model';

const API = `${environment.apiBaseUrl}/api/v1`;
const ORDERS_URL = `${API}/orders`;
const CHECKOUT_URL = `${API}/orders/checkout`;
const DELIVERY_COST_URL = `${API}/delivery-cost/calculate`;
const PAYMENT_TYPES_URL = `${environment.apiBaseUrl}${environment.apiPath}/payment_types`;
const DELIVERY_TYPES_URL = `${environment.apiBaseUrl}${environment.apiPath}/delivery_types`;
const addressesUrl = (clientId: number) => `${API}/clients/${clientId}/addresses`;

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

const NO_ADDRESS_MESSAGE =
  'Your company has no active delivery address yet. Please ask your administrator to add one before placing an order.';
const AGENT_NO_ADDRESS_MESSAGE =
  'A customer in your cart has no active delivery address. Please ask your Starlinger contact to add one before placing the order.';
const SHIPPING_FAILED_MESSAGE =
  'Shipping cost could not be calculated. Please review your delivery address before placing the order.';
const ADDRESS_LOAD_FAILED_MESSAGE = 'The delivery addresses could not be loaded. Please try again.';
const NO_METHOD_MESSAGE =
  'No payment or delivery method is available right now. Please try again later or contact support.';

function product(id: number, overrides: Partial<ShopProduct> = {}): ShopProduct {
  return {
    id,
    code: `P${id}`,
    name: `Product ${id}`,
    price: 10,
    image: PIXEL,
    isFavorite: false,
    group: '',
    inStock: true,
    qtyStep: null,
    ...overrides
  };
}

function line(p: ShopProduct, quantity: number, client?: { id: number; name: string; code: string }): CartItem {
  return {
    id: `cart-${p.id}-${client?.id ?? 'self'}`,
    product: p,
    quantity,
    isFavorite: false,
    discountPercent: p.discountPercent ?? 0,
    ...(client ? { clientId: client.id, clientName: client.name, clientCode: client.code } : {})
  };
}

function address(id: number, overrides: Partial<ClientAddress> = {}): ClientAddress {
  return {
    id,
    street: `Street ${id}`,
    city: 'Vienna',
    isBilling: false,
    isDelivery: true,
    isActive: true,
    country: { id: 40, name: 'Austria', code: 'AT', taxType: { id: 1, name: 'VAT', percent: '20.00' } },
    ...overrides
  };
}

function user(roles: string[], clientId: number | null = 5): User {
  return {
    id: 1,
    email: 'buyer@example.com',
    roles,
    firstName: 'Bea',
    lastName: 'Buyer',
    ...(clientId
      ? { client: { '@id': `/api/v1/clients/${clientId}`, '@type': 'Client', id: clientId, name: 'Own Co', code: 'OWN', isActive: true, isArchived: false } }
      : {})
  };
}

// Two lines: 2 x P1 (100.00 list, 10% off = 90.00, 0.5 kg) and 1 x P2 (20.00, 1.5 kg).
// Subtotal 200.00, weight 2.5 kg.
const P1 = product(1, { price: 100, weight: '0,5 kg', discountPercent: 10, discountedPrice: 90, hasDiscount: true });
const P2 = product(2, { price: 20, weight: '1.5' });
const CLIENT_7 = { id: 7, name: 'Client 7', code: 'C7' };
const CLIENT_9 = { id: 9, name: 'Client 9', code: 'C9' };

const BILLING = address(11, { street: 'Bill St 1', isBilling: true, isDelivery: false });
const SHIPPING = address(12, { street: 'Ship St 2', city: 'Linz' });

const UNCHANGED: CartRefreshResult = { priceChanges: [], unavailable: [], weightChanged: false };

describe('CheckoutComponent', () => {
  let fixture: ComponentFixture<CheckoutComponent>;
  let component: CheckoutComponent;
  let httpMock: HttpTestingController;
  let cart: CartService;
  let wishlist: WishlistService;
  let notification: jasmine.SpyObj<NotificationService>;
  let budget: jasmine.SpyObj<BudgetService>;
  let navigate: jasmine.Spy;
  let refresh: jasmine.SpyObj<CartRefreshService>;

  function setup(options: { cart: CartItem[]; user?: User | null }): void {
    const currentUser = options.user === undefined ? user([USER_ROLES.CLIENT]) : options.user;
    localStorage.setItem('cart_items', JSON.stringify(options.cart));

    const auth = {
      hasRole: (role: string) => !!currentUser?.roles.includes(role),
      getCurrentUser: () => currentUser,
      getClientInfo: () => null,
      sessionEnded$: EMPTY,
      currentUser$: of(currentUser)
    };
    const quietLogger = jasmine.createSpyObj('ScopedLogger', ['debug', 'info', 'warn', 'error']);
    const logger = jasmine.createSpyObj('LoggerService', ['debug', 'info', 'warn', 'error', 'createLogger']);
    logger.createLogger.and.returnValue(quietLogger);
    notification = jasmine.createSpyObj('NotificationService', ['success', 'error', 'info', 'warning']);
    budget = jasmine.createSpyObj('BudgetService', ['refresh']);
    // Reloading the products is CartRefreshService's own spec; here: what the checkout does with the result.
    refresh = jasmine.createSpyObj<CartRefreshService>('CartRefreshService', ['refresh', 'review', 'hasChanges', 'reviewUnavailable']);
    refresh.refresh.and.returnValue(of(UNCHANGED));
    refresh.review.and.resolveTo(false);
    refresh.reviewUnavailable.and.resolveTo(false);
    refresh.hasChanges.and.callFake(result => !!result && (result.priceChanges.length > 0 || result.unavailable.length > 0));

    TestBed.configureTestingModule({
      imports: [CheckoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth },
        { provide: AgentClientSelectionService, useValue: { getSelectedClient: () => null, selectedClient$: of(null) } },
        { provide: NotificationService, useValue: notification },
        { provide: BudgetService, useValue: budget },
        { provide: LoggerService, useValue: logger },
        { provide: CartRefreshService, useValue: refresh }
      ]
    });

    httpMock = TestBed.inject(HttpTestingController);
    cart = TestBed.inject(CartService);
    wishlist = TestBed.inject(WishlistService);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(CheckoutComponent);
    component = fixture.componentInstance;
  }

  /** Runs ngOnInit; the address, payment type and delivery type requests are open afterwards. */
  function init(): void {
    fixture.detectChanges();
  }

  function flushAddresses(clientId: number, addresses: ClientAddress[]): void {
    httpMock.expectOne(addressesUrl(clientId)).flush({ member: addresses, totalItems: addresses.length });
  }

  function flushTypes(paymentActive = true, deliveryActive = true): void {
    httpMock.expectOne(r => r.url === PAYMENT_TYPES_URL).flush({
      member: [{ id: 2, name: 'Old', isActive: false }, { id: 3, name: 'Invoice', isActive: paymentActive }],
      totalItems: 2
    });
    httpMock.expectOne(r => r.url === DELIVERY_TYPES_URL).flush({
      member: [{ id: 4, name: 'Express', isActive: deliveryActive }],
      totalItems: 1
    });
  }

  function expectDeliveryCost(countryId: number, weight: number): TestRequest {
    return httpMock.expectOne(r =>
      r.url === DELIVERY_COST_URL &&
      r.params.get('countryId') === String(countryId) &&
      r.params.get('weight') === String(weight)
    );
  }

  function flushDeliveryCost(countryId: number, weight: number, totalShippingCost: number): void {
    expectDeliveryCost(countryId, weight).flush({
      deliveryCost: totalShippingCost,
      fuelSurchargeMultiplier: 1,
      fuelSurchargeCost: 0,
      packagingCost: 0,
      totalShippingCost,
      deliveryDays: 2
    });
  }

  /** Regular customer with a billing and one delivery address, shipping 25.50, ready to order. */
  function initReadyCustomer(items: CartItem[] = [line(P1, 2), line(P2, 1)]): void {
    setup({ cart: items });
    init();
    flushAddresses(5, [BILLING, SHIPPING]);
    flushTypes();
    flushDeliveryCost(40, 2.5, 25.5);
    fixture.detectChanges();
  }

  /** Agent with a line for client 7 (billing + delivery in AT) and one for client 9 (delivery in CH, 7.7%). */
  function initReadyAgent(): void {
    setup({
      cart: [line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)],
      user: user([USER_ROLES.CLIENT_AGENT])
    });
    init();
    flushAddresses(7, [address(70, { street: 'Bill 7', isBilling: true, isDelivery: false }), address(71, { street: 'Ship 7' })]);
    flushAddresses(9, [address(91, {
      street: 'Ship 9',
      city: 'Bern',
      country: { id: 41, name: 'Switzerland', code: 'CH', taxType: { id: 2, name: 'MWST', percent: '7.7' } }
    })]);
    flushTypes();
    flushDeliveryCost(40, 1, 10);
    flushDeliveryCost(41, 1.5, 12.5);
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
  /** Text of a node with its text fragments joined by single spaces (the compiler drops whitespace between tags). */
  function textOf(node: Element | null | undefined): string {
    if (!node) {
      return '';
    }
    const parts: string[] = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const part = (walker.currentNode.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (part) {
        parts.push(part);
      }
    }
    return parts.join(' ');
  }
  const text = (selector: string): string => textOf(el().querySelector(selector));
  const texts = (selector: string): string[] => Array.from(el().querySelectorAll(selector)).map(node => textOf(node));
  const placeOrderButton = (): HTMLButtonElement => el().querySelector('.checkout__btn--primary') as HTMLButtonElement;
  const saveDraftButton = (): HTMLButtonElement => el().querySelector('.checkout__btn--outline') as HTMLButtonElement;
  const notice = (): string => text('.checkout__notice');
  const summaryRows = (): string[] => texts('.checkout__summary-row');
  /** The stored lines; a cart stored before it had a key is a plain array. */
  const storedCart = (): CartItem[] => {
    const stored = JSON.parse(localStorage.getItem('cart_items') ?? '[]');
    return Array.isArray(stored) ? stored : stored.items;
  };

  function typeReference(value: string): void {
    const input = el().querySelector('input.checkout__reference-input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  describe('loading of addresses, payment and delivery types', () => {
    it('requests the own company addresses and the payment and delivery types on init', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();

      const addresses = httpMock.expectOne(addressesUrl(5));
      const payment = httpMock.expectOne(r => r.url === PAYMENT_TYPES_URL);
      const delivery = httpMock.expectOne(r => r.url === DELIVERY_TYPES_URL);

      expect(addresses.request.method).toBe('GET');
      expect(payment.request.method).toBe('GET');
      expect(payment.request.params.get('page')).toBe('1');
      expect(payment.request.params.get('itemsPerPage')).toBe('100');
      expect(payment.request.headers.get('Accept')).toBe('application/ld+json');
      expect(delivery.request.params.get('page')).toBe('1');
      expect(delivery.request.params.get('itemsPerPage')).toBe('100');

      addresses.flush({ member: [], totalItems: 0 });
      payment.flush({ member: [], totalItems: 0 });
      delivery.flush({ member: [], totalItems: 0 });
    });

    it('shows a placeholder for shipping and keeps the order blocked without a reason while loading', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();

      expect(summaryRows().find(row => row.startsWith('Delivery'))).toBe('Delivery ...');
      expect(placeOrderButton().disabled).toBeTrue();
      expect(el().querySelector('.checkout__notice')).toBeNull();

      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 2.5, 25.5);
    });

    it('prices delivery for the country of the first active delivery address, the cart weight and the selected delivery type', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [
        address(8, { street: 'Inactive', isActive: false }),
        BILLING,
        SHIPPING,
        address(13, { street: 'Second' })
      ]);
      flushTypes();

      const cost = expectDeliveryCost(40, 2.5);
      expect(cost.request.method).toBe('GET');
      // The type the order is placed with, so the server calculates the same charge.
      expect(cost.request.params.get('deliveryTypeId')).toBe('4');
      cost.flush({ totalShippingCost: 25.5 });

      expect(component.selectedShippingAddressId()).toBe(12);
      expect(component.availableShippingAddresses().map(a => a.id)).toEqual([12, 13]);
      expect(component.shippingAddress()).toBe('Ship St 2, Linz, Austria');
      expect(component.billingAddress()).toBe('Bill St 1, Vienna, Austria');
    });

    it('selects the first active payment type and delivery type', () => {
      initReadyCustomer();

      expect(component.selectedPaymentTypeId()).toBe(3);
      expect(component.selectedDeliveryTypeId()).toBe(4);
    });

    it('skips the address request for a user without a company and explains the missing address', () => {
      setup({ cart: [line(P1, 2)], user: user([USER_ROLES.CLIENT], null) });
      init();
      flushTypes();
      fixture.detectChanges();

      httpMock.expectNone(addressesUrl(5));
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(NO_ADDRESS_MESSAGE);
    });

    it('stops loading and notifies the user when the address stream fails', () => {
      setup({ cart: [line(P1, 2)] });
      spyOn(TestBed.inject(AddressService), 'getAddressesByClient').and.returnValue(throwError(() => new Error('boom')));
      init();
      flushTypes();
      fixture.detectChanges();

      expect(component.isLoadingShipping()).toBeFalse();
      expect(notification.error).toHaveBeenCalledWith('Could not load your addresses. Please try again.');
      expect(placeOrderButton().disabled).toBeTrue();
    });

    it('tells the user that the addresses could not be loaded when the address request fails', () => {
      setup({ cart: [line(P1, 2)] });
      init();
      httpMock.expectOne(addressesUrl(5)).flush('fail', { status: 500, statusText: 'Server Error' });
      flushTypes();
      fixture.detectChanges();

      expect(notification.error).toHaveBeenCalledWith('Could not load your addresses. Please try again.');
      expect(notice()).not.toBe(NO_ADDRESS_MESSAGE);
      expect(notice()).toBe(ADDRESS_LOAD_FAILED_MESSAGE);
      expect(text('.checkout__address-error')).toBe('Could not load your addresses. Try again');
      expect(placeOrderButton().disabled).toBeTrue();
    });

    it('loads the addresses again on "Try again" and unblocks the order once they arrive', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      httpMock.expectOne(addressesUrl(5)).flush('fail', { status: 500, statusText: 'Server Error' });
      flushTypes();
      fixture.detectChanges();

      (el().querySelector('.checkout__retry-btn') as HTMLButtonElement).click();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushDeliveryCost(40, 2.5, 25.5);
      fixture.detectChanges();

      expect(el().querySelector('.checkout__address-error')).toBeNull();
      expect(el().querySelector('.checkout__notice')).toBeNull();
      expect(placeOrderButton().disabled).toBeFalse();
    });

    it('blocks the order instead of charging 0,00 when the delivery address has no country', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, address(12, { country: undefined })]);
      flushTypes();
      fixture.detectChanges();

      httpMock.expectNone(r => r.url === DELIVERY_COST_URL);
      expect(summaryRows()).toContain('Delivery Shipping unavailable');
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(SHIPPING_FAILED_MESSAGE);
    });
  });

  describe('order lines and totals', () => {
    it('renders each line with list price, discount and line total', () => {
      initReadyCustomer();

      const rows = Array.from(el().querySelectorAll('.checkout__table-row:not(.checkout__table-row--header)'));
      expect(rows.length).toBe(2);
      const cell = (row: Element, name: string) => (row.querySelector(`.checkout__cell--${name}`)?.textContent ?? '').trim();

      expect(rows[0].querySelector('.checkout__product-code .checkout__value')?.textContent).toBe('P1');
      expect(cell(rows[0], 'price')).toBe('€ 100,00');
      expect(cell(rows[0], 'discount')).toBe('-10%');
      expect(cell(rows[0], 'total')).toBe('€ 180,00');
      expect(rows[0].querySelector('.checkout__old-price')?.textContent).toBe('€ 100,00');
      expect(rows[0].querySelector('.checkout__final-price')?.textContent).toBe('€ 90,00');

      expect(cell(rows[1], 'price')).toBe('€ 20,00');
      expect(cell(rows[1], 'discount')).toBe('-');
      expect(cell(rows[1], 'total')).toBe('€ 20,00');
      expect(rows[1].querySelector('.checkout__old-price')).toBeNull();
      expect(text('.checkout__count')).toBe('3');
    });

    it('derives the discounted unit price from the percentage when the API sent no discounted price', () => {
      const percentOnly = product(3, { price: 200, discountPercent: 25 });
      setup({ cart: [line(percentOnly, 2)] });

      expect(component.getDiscountedPrice(component.cartItems()[0])).toBe(150);
      expect(component.subtotal()).toBe(300);
    });

    it('shows weight, items, delivery and the net total like the old shop, without adding the tax of the shipping country', () => {
      initReadyCustomer();

      expect(summaryRows()).toEqual([
        'Total weight 2.50 kg',
        'Subtotal € 200,00',
        'Delivery € 25,50',
        'Total value without 20 % VAT € 225,50'
      ]);
      expect(component.subtotal()).toBe(200);
      expect(component.total()).toBe(225.5);
    });

    it('says "Total value" without naming VAT for a company that pays none', () => {
      const own = user([USER_ROLES.CLIENT]);
      setup({ cart: [line(P1, 2), line(P2, 1)], user: { ...own, client: { ...own.client!, vatExempt: true } } });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 2.5, 25.5);
      fixture.detectChanges();

      expect(summaryRows()).toContain('Total value € 225,50');
      expect(summaryRows().some(row => row.includes('VAT'))).toBeFalse();
    });

    it('hides the weight row when no product has a weight', () => {
      setup({ cart: [line(product(4, { price: 5 }), 1)] });
      init();
      flushAddresses(5, [SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 0, 9);
      fixture.detectChanges();

      expect(summaryRows().some(row => row.startsWith('Total weight'))).toBeFalse();
    });

    it('shows a zero total and no order button action for an empty cart', () => {
      setup({ cart: [] });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 0, 9);
      fixture.detectChanges();

      expect(summaryRows()).toContain('Delivery € 0,00');
      expect(summaryRows()).toContain('Total value without 20 % VAT € 0,00');
      expect(placeOrderButton().disabled).toBeTrue();
      expect(el().querySelector('.checkout__notice')).toBeNull();

      component.onPlaceOrder();
      component.onSaveDraft();
      httpMock.expectNone(r => r.url.startsWith(ORDERS_URL));
    });
  });

  describe('conditions that block "Place order"', () => {
    it('enables the button and shows no notice when everything is selected and priced', () => {
      initReadyCustomer();

      expect(component.isCheckoutValid()).toBeTrue();
      expect(placeOrderButton().disabled).toBeFalse();
      expect(el().querySelector('.checkout__notice')).toBeNull();
      expect(el().querySelector('.checkout__error')).toBeNull();
    });

    it('blocks the order and explains it when the company has no active delivery address', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, address(14, { isActive: false })]);
      flushTypes();
      fixture.detectChanges();

      httpMock.expectNone(r => r.url === DELIVERY_COST_URL);
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(NO_ADDRESS_MESSAGE);
      expect(el().querySelector('.checkout__shipping-address')).toBeNull();
    });

    it('sends nothing and repeats the reason when the order is triggered without a delivery address', () => {
      setup({ cart: [line(P1, 2)] });
      init();
      flushAddresses(5, [BILLING]);
      flushTypes();

      component.onPlaceOrder();
      fixture.detectChanges();

      httpMock.expectNone(r => r.url.startsWith(ORDERS_URL));
      expect(notification.error).toHaveBeenCalledWith(NO_ADDRESS_MESSAGE);
      expect(text('.checkout__error')).toBe(NO_ADDRESS_MESSAGE);
      expect(component.isPlacingOrder()).toBeFalse();
    });

    it('blocks the order for a line that is currently not available and names the product', () => {
      initReadyCustomer([line(P1, 2), line(product(2, { price: 20, weight: '1.5', inStock: false }), 1)]);

      expect(texts('.checkout__stock-badge')).toEqual(['Currently not available']);
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe('P2 is currently not available. Remove it from the cart to place the order.');

      component.onPlaceOrder();
      httpMock.expectNone(r => r.url.startsWith(ORDERS_URL));
    });

    it('allows the order again once the unavailable line is removed', () => {
      initReadyCustomer([line(P1, 2), line(product(2, { price: 20, weight: '1.5', inStock: false }), 1)]);

      const rows = el().querySelectorAll('.checkout__table-row:not(.checkout__table-row--header)');
      (rows[1].querySelector('.checkout__cell--actions .checkout__delete-btn') as HTMLButtonElement).click();
      flushDeliveryCost(40, 1, 12);
      fixture.detectChanges();

      expect(el().querySelector('.checkout__stock-badge')).toBeNull();
      expect(placeOrderButton().disabled).toBeFalse();
      expect(el().querySelector('.checkout__notice')).toBeNull();
    });

    it('shows "Shipping unavailable" instead of a zero cost and blocks the order when pricing fails', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      expectDeliveryCost(40, 2.5).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(summaryRows()).toContain('Delivery Shipping unavailable');
      expect(texts('.checkout__summary-row .checkout__error')).toEqual([
        'Shipping cost could not be calculated. Please check your delivery address or try again.'
      ]);
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(SHIPPING_FAILED_MESSAGE);
    });

    it('blocks the order when the delivery cost response itself reports an error', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      expectDeliveryCost(40, 2.5).flush({ totalShippingCost: 0, error: true });
      fixture.detectChanges();

      expect(component.deliveryCostError()).toBeTrue();
      expect(placeOrderButton().disabled).toBeTrue();
    });

    it('blocks the order when no active payment type exists', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes(false, true);
      flushDeliveryCost(40, 2.5, 25.5);
      fixture.detectChanges();

      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(NO_METHOD_MESSAGE);
    });

    it('blocks the order when the payment and delivery types cannot be loaded', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      httpMock.expectOne(r => r.url === PAYMENT_TYPES_URL).flush('fail', { status: 500, statusText: 'Server Error' });
      httpMock.expectOne(r => r.url === DELIVERY_TYPES_URL).flush('fail', { status: 500, statusText: 'Server Error' });
      flushDeliveryCost(40, 2.5, 25.5);
      fixture.detectChanges();

      expect(component.selectedPaymentTypeId()).toBeNull();
      expect(component.selectedDeliveryTypeId()).toBeNull();
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(NO_METHOD_MESSAGE);
    });
  });

  describe('placing an order as a regular customer', () => {
    const placed = (order: { id: number; orderNumber: string }) => ({ checkoutReference: 'CHK-77', orders: [order] });

    it('posts the cart as one order for the own company, with the cart key and the total shown', () => {
      initReadyCustomer();
      typeReference('  PO-4711  ');

      placeOrderButton().click();

      httpMock.expectNone(ORDERS_URL);
      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual({
        isDraft: false,
        customerReference: 'PO-4711',
        notes: null,
        paymentType: '/api/v1/payment_types/3',
        deliveryType: '/api/v1/delivery_types/4',
        cartKey: cart.cartKey(),
        groups: [{
          onBehalfOfClient: null,
          shippingAddressId: 12,
          billingAddressId: 11,
          items: [
            { product: '/api/v1/products/1', quantity: 2 },
            { product: '/api/v1/products/2', quantity: 1 }
          ],
          // 2 x 90,00 + 1 x 20,00 + 25,50 delivery, net
          expectedTotal: 225.5
        }]
      });
      expect(req.request.body.cartKey).toMatch(/^[0-9a-f-]{36}$/);
      req.flush(placed({ id: 77, orderNumber: 'ORD-77' }));
    });

    it('sends a null customer reference when the field is left empty', () => {
      initReadyCustomer();
      typeReference('   ');

      placeOrderButton().click();

      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.customerReference).toBeNull();
      req.flush(placed({ id: 77, orderNumber: 'ORD-77' }));
    });

    it('clears the cart, refreshes the budget and opens the success page with the created order', () => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(placed({ id: 77, orderNumber: 'ORD-77' }));

      expect(cart.cartItems()).toEqual([]);
      expect(cart.cartKey()).toBeNull();
      expect(storedCart()).toEqual([]);
      expect(budget.refresh).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledOnceWith(
        ['/customer/shop/order-success'],
        { queryParams: { orderNumber: 'ORD-77', orderId: 77 } }
      );
      expect(component.isPlacingOrder()).toBeFalse();
    });

    it('falls back to the order id when the response carries no order number', () => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(placed({ id: 78, orderNumber: '' }));

      expect(navigate).toHaveBeenCalledOnceWith(
        ['/customer/shop/order-success'],
        { queryParams: { orderNumber: 78, orderId: 78 } }
      );
    });

    it('disables the button while the request is in flight and never sends it twice', () => {
      initReadyCustomer();

      placeOrderButton().click();
      fixture.detectChanges();
      expect(placeOrderButton().disabled).toBeTrue();
      component.onPlaceOrder();
      component.onSaveDraft();

      httpMock.expectNone(ORDERS_URL);
      const requests = httpMock.match(CHECKOUT_URL);
      expect(requests.length).toBe(1);
      requests[0].flush(placed({ id: 77, orderNumber: 'ORD-77' }));
    });

    it('sends the same cart key again after a lost response, so the API places the cart once', () => {
      initReadyCustomer();

      placeOrderButton().click();
      const first = httpMock.expectOne(CHECKOUT_URL);
      const key = first.request.body.cartKey;
      first.flush(null, { status: 504, statusText: 'Gateway Timeout' });
      fixture.detectChanges();

      placeOrderButton().click();
      const second = httpMock.expectOne(CHECKOUT_URL);
      expect(second.request.body.cartKey).toBe(key);
      second.flush(placed({ id: 77, orderNumber: 'ORD-77' }), { status: 200, statusText: 'OK' });

      expect(navigate).toHaveBeenCalledOnceWith(
        ['/customer/shop/order-success'],
        { queryParams: { orderNumber: 'ORD-77', orderId: 77 } }
      );
    });

    it('shows the reason sent by the API, keeps the cart and re-enables the button when the order is rejected', () => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(
        { detail: 'Purchase limit exceeded.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      fixture.detectChanges();

      expect(text('.checkout__error')).toBe('Purchase limit exceeded.');
      expect(notification.error).toHaveBeenCalledWith('Purchase limit exceeded.');
      expect(cart.cartItems().length).toBe(2);
      expect(storedCart().length).toBe(2);
      expect(placeOrderButton().disabled).toBeFalse();
      expect(navigate).not.toHaveBeenCalled();
      expect(budget.refresh).not.toHaveBeenCalled();
    });

    it('uses the "message" field of the error body when there is no detail', () => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush({ message: 'Product P1 is out of stock.' }, { status: 400, statusText: 'Bad Request' });
      fixture.detectChanges();

      expect(text('.checkout__error')).toBe('Product P1 is out of stock.');
    });

    it('shows a generic message when the API gives no reason', () => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(text('.checkout__error')).toBe('Failed to place order. Please try again.');
      expect(notification.error).toHaveBeenCalledWith('Failed to place order. Please try again.');
      expect(cart.cartItems().length).toBe(2);
    });

    it('clears the previous error and succeeds on a retry', () => {
      initReadyCustomer();
      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      placeOrderButton().click();
      fixture.detectChanges();
      expect(el().querySelector('.checkout__error')).toBeNull();
      httpMock.expectOne(CHECKOUT_URL).flush(placed({ id: 80, orderNumber: 'ORD-80' }));

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(cart.cartItems()).toEqual([]);
    });

    it('orders every line for the own company, whatever customer a line names', () => {
      initReadyCustomer([line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)]);

      placeOrderButton().click();

      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.groups.length).toBe(1);
      expect(req.request.body.groups[0].onBehalfOfClient).toBeNull();
      expect(req.request.body.groups[0].items).toEqual([
        { product: '/api/v1/products/1', quantity: 2 },
        { product: '/api/v1/products/2', quantity: 1 }
      ]);
      req.flush(placed({ id: 77, orderNumber: 'ORD-77' }));
    });

    it('shows and sends line totals rounded to cents, like the order is charged', () => {
      const cheap = (id: number) => product(id, { price: 0.335, weight: '0' });
      setup({ cart: [line(cheap(1), 3), line(cheap(2), 3), line(cheap(3), 3)] });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 0, 7);
      fixture.detectChanges();

      expect(component.getItemTotal(component.cartItems()[0])).toBe(1.01);
      expect(component.subtotal()).toBe(3.03);
      expect(component.total()).toBe(10.03);

      placeOrderButton().click();
      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.groups[0].expectedTotal).toBe(10.03);
      req.flush(placed({ id: 77, orderNumber: 'ORD-77' }));
    });
  });

  describe("today's prices", () => {
    it('reloads the products when the checkout opens and shows what changed', fakeAsync(() => {
      initReadyCustomer();
      tick();

      expect(refresh.refresh).toHaveBeenCalledTimes(1);
      expect(refresh.review).toHaveBeenCalledOnceWith(UNCHANGED, undefined);
    }));

    it('reloads them once more right before placing and places when nothing changed', () => {
      initReadyCustomer();
      refresh.refresh.calls.reset();

      placeOrderButton().click();

      expect(refresh.refresh).toHaveBeenCalledTimes(1);
      httpMock.expectOne(CHECKOUT_URL).flush({ checkoutReference: 'CHK-1', orders: [{ id: 1, orderNumber: 'ORD-1' }] });
    });

    it('shows a change found right before placing instead of placing', fakeAsync(() => {
      initReadyCustomer();
      const changed = { ...UNCHANGED, priceChanges: ['Price of P2 changed from € 20,00 to € 21,00'] };
      refresh.refresh.and.returnValue(of(changed));
      refresh.review.calls.reset();

      placeOrderButton().click();
      tick();
      fixture.detectChanges();

      httpMock.expectNone(CHECKOUT_URL);
      expect(refresh.review).toHaveBeenCalledOnceWith(changed, undefined);
      expect(placeOrderButton().disabled).toBeFalse();
    }));

    it('places anyway when the products cannot be reloaded: the API still checks the total', () => {
      initReadyCustomer();
      refresh.refresh.and.returnValue(of(null));

      placeOrderButton().click();

      httpMock.expectOne(CHECKOUT_URL).flush({ checkoutReference: 'CHK-1', orders: [{ id: 1, orderNumber: 'ORD-1' }] });
      expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('prices delivery again when the reloaded products weigh something else', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      const reloaded = new Subject<CartRefreshResult | null>();
      refresh.refresh.and.returnValue(reloaded);
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 2.5, 25.5);

      reloaded.next({ ...UNCHANGED, weightChanged: true });

      flushDeliveryCost(40, 2.5, 30);
      expect(component.shippingCost()).toBe(30);
    });

    it('prices delivery again once unavailable lines were removed', fakeAsync(() => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      let removed!: (value: boolean) => void;
      refresh.review.and.returnValue(new Promise(resolve => (removed = resolve)));
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushTypes();
      flushDeliveryCost(40, 2.5, 25.5);

      cart.removeItem('cart-2-self');
      removed(true);
      tick();

      flushDeliveryCost(40, 1, 12);
      expect(component.total()).toBe(192);
    }));

    it('on a changed total (409) takes the delivery the order would cost, reloads and shows the changes', fakeAsync(() => {
      initReadyCustomer();
      refresh.review.calls.reset();
      const reloaded = { ...UNCHANGED, priceChanges: ['Price of P2 changed from € 20,00 to € 21,00'] };

      placeOrderButton().click();
      refresh.refresh.and.returnValue(of(reloaded));
      httpMock.expectOne(CHECKOUT_URL).flush({
        detail: CART_CHANGED_MESSAGE,
        groups: [{ index: 0, expectedTotal: 225.5, itemsTotal: 201, deliveryCost: 27, total: 228, items: [] }]
      }, { status: 409, statusText: 'Conflict' });
      tick();
      fixture.detectChanges();

      expect(component.shippingCost()).toBe(27);
      expect(refresh.review).toHaveBeenCalledOnceWith(reloaded, CART_CHANGED_MESSAGE);
      expect(text('.checkout__error')).toBe(CART_CHANGED_MESSAGE);
      expect(notification.error).not.toHaveBeenCalled();
      expect(cart.cartItems().length).toBe(2);
      expect(navigate).not.toHaveBeenCalled();
      expect(placeOrderButton().disabled).toBeFalse();
    }));

    it('on unavailable products (422) offers to remove exactly those lines', fakeAsync(() => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush({
        detail: 'These products are no longer available: P2.',
        unavailableProducts: [{ productId: 2, partNo: 'P2', name: 'Product 2' }]
      }, { status: 422, statusText: 'Unprocessable Entity' });
      tick();
      fixture.detectChanges();

      expect(refresh.reviewUnavailable).toHaveBeenCalledOnceWith([2]);
      expect(notification.error).not.toHaveBeenCalled();
      expect(placeOrderButton().disabled).toBeFalse();
      expect(navigate).not.toHaveBeenCalled();
    }));

    it('shows the reason when the same cart is still being placed elsewhere (409 without changes)', () => {
      initReadyCustomer();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(
        { detail: 'This order is already being placed. Please check your orders before you try again.' },
        { status: 409, statusText: 'Conflict' }
      );
      fixture.detectChanges();

      expect(text('.checkout__error')).toBe('This order is already being placed. Please check your orders before you try again.');
      expect(refresh.review).toHaveBeenCalledTimes(1);
    });
  });

  describe('choosing a shipping address', () => {
    const SECOND = address(13, {
      street: 'Zweite 3',
      city: 'Bern',
      country: { id: 41, name: 'Switzerland', code: 'CH', taxType: { id: 2, name: 'MWST', percent: '7.7' } }
    });

    function initWithTwoAddresses(): void {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      init();
      flushAddresses(5, [BILLING, SHIPPING, SECOND]);
      flushTypes();
      flushDeliveryCost(40, 2.5, 25.5);
      fixture.detectChanges();
    }

    it('shows the single delivery address as plain text', () => {
      initReadyCustomer();

      expect(el().querySelector('.checkout__shipping-address select')).toBeNull();
      expect(text('.checkout__shipping-address-static')).toBe('Ship St 2, Linz, Austria');
    });

    it('offers a selection when several delivery addresses exist', () => {
      initWithTwoAddresses();

      expect(texts('.checkout__shipping-address select option')).toEqual([
        'Ship St 2, Linz, Austria',
        'Zweite 3, Bern, Switzerland'
      ]);
    });

    it('re-prices delivery for the chosen address and orders to it', () => {
      initWithTwoAddresses();

      const select = el().querySelector('.checkout__shipping-address select') as HTMLSelectElement;
      select.selectedIndex = 1;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(placeOrderButton().disabled).toBeTrue();
      flushDeliveryCost(41, 2.5, 40);
      fixture.detectChanges();

      expect(summaryRows()).toEqual([
        'Total weight 2.50 kg',
        'Subtotal € 200,00',
        'Delivery € 40,00',
        'Total value without 20 % VAT € 240,00'
      ]);

      placeOrderButton().click();
      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.groups[0].shippingAddressId).toBe(13);
      expect(req.request.body.groups[0].expectedTotal).toBe(240);
      req.flush({ checkoutReference: 'CHK-77', orders: [{ id: 77, orderNumber: 'ORD-77' }] });
    });

    it('ignores an address id that is not one of the delivery addresses', () => {
      initWithTwoAddresses();

      component.onShippingAddressChange('999');

      httpMock.expectNone(r => r.url === DELIVERY_COST_URL);
      expect(component.selectedShippingAddressId()).toBe(12);
    });

    it('keeps the last requested delivery cost when responses arrive out of order', () => {
      initWithTwoAddresses();

      component.onShippingAddressChange(13);
      component.onShippingAddressChange(12);
      const forSecond = expectDeliveryCost(41, 2.5);
      const forFirst = expectDeliveryCost(40, 2.5);
      forFirst.flush({ totalShippingCost: 25.5 });
      // The superseded request is cancelled, so its response can never arrive.
      expect(forSecond.cancelled).toBeTrue();

      expect(component.selectedShippingAddressId()).toBe(12);
      expect(component.shippingCost()).toBe(25.5);
    });
  });

  describe('editing the cart on the checkout page', () => {
    function rowAt(index: number): Element {
      return el().querySelectorAll('.checkout__table-row:not(.checkout__table-row--header)')[index];
    }

    it('updates the cart and re-prices delivery when a quantity is increased', () => {
      initReadyCustomer();

      (rowAt(0).querySelector('.checkout__cell--quantity .ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(placeOrderButton().disabled).toBeTrue();
      flushDeliveryCost(40, 3, 30);
      fixture.detectChanges();

      expect(cart.cartItems()[0].quantity).toBe(3);
      expect((rowAt(0).querySelector('.checkout__cell--total')?.textContent ?? '').trim()).toBe('€ 270,00');
      expect(summaryRows()).toEqual([
        'Total weight 3.00 kg',
        'Subtotal € 290,00',
        'Delivery € 30,00',
        'Total value without 20 % VAT € 320,00'
      ]);
      expect(placeOrderButton().disabled).toBeFalse();
    });

    it('removes a line and re-prices delivery for the remaining weight', () => {
      initReadyCustomer();

      (rowAt(0).querySelector('.checkout__cell--actions .checkout__delete-btn') as HTMLButtonElement).click();
      flushDeliveryCost(40, 1.5, 15);
      fixture.detectChanges();

      expect(cart.cartItems().map(i => i.product.code)).toEqual(['P2']);
      expect(storedCart().length).toBe(1);
      // 20.00 + 15.00 delivery, no tax
      expect(summaryRows()).toContain('Total value without 20 % VAT € 35,00');
    });

    it('tells the user when a typed quantity was adjusted to the order step and hides the toast afterwards', fakeAsync(() => {
      initReadyCustomer();

      const selector = fixture.debugElement.query(By.css('.checkout__cell--quantity ui-quantity-selector'));
      selector.triggerEventHandler('quantityAdjusted', { original: 7, adjusted: 10, step: 5 });
      fixture.detectChanges();

      expect(el().querySelector('ui-toast')?.textContent).toContain('Quantity adjusted to 10 to match the minimum step of 5.');

      tick(3000);
      fixture.detectChanges();
      expect(el().querySelector('ui-toast')).toBeNull();
    }));

    it('adds a line to the wishlist when it is marked as favorite and removes it when unmarked', () => {
      initReadyCustomer();
      const favorite = () => fixture.debugElement.query(By.css('ui-favorite-button'));

      favorite().triggerEventHandler('toggleFavorite', true);
      fixture.detectChanges();

      expect(cart.cartItems()[0].isFavorite).toBeTrue();
      expect(wishlist.wishlistItems()).toEqual([jasmine.objectContaining({
        productId: 1,
        productCode: 'P1',
        productName: 'Product 1',
        price: 100,
        quantity: 1,
        isFavorite: true
      })]);

      favorite().triggerEventHandler('toggleFavorite', false);

      expect(cart.cartItems()[0].isFavorite).toBeFalse();
      expect(wishlist.wishlistItems()).toEqual([]);
    });
  });

  describe('saving a draft as a regular customer', () => {
    it('posts the cart as a draft, clears it and returns to the product list', () => {
      initReadyCustomer();
      typeReference('PO-1');

      saveDraftButton().click();

      const req = httpMock.expectOne(ORDERS_URL);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        customerReference: 'PO-1',
        items: [
          { product: '/api/v1/products/1', quantity: 2 },
          { product: '/api/v1/products/2', quantity: 1 }
        ],
        isDraft: true,
        billingAddress: 'Bill St 1, Vienna, Austria',
        shippingAddress: 'Ship St 2, Linz, Austria',
        shippingAddressId: 12,
        paymentType: '/api/v1/payment_types/3',
        deliveryType: '/api/v1/delivery_types/4',
        onBehalfOfClient: null
      });
      req.flush({ id: 90, orderNumber: 'ORD-90', isDraft: true });

      expect(cart.cartItems()).toEqual([]);
      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
      expect(component.isPlacingOrder()).toBeFalse();
    });

    it('can be saved without a delivery address, payment type or delivery type', () => {
      setup({ cart: [line(P1, 2)] });
      init();
      flushAddresses(5, []);
      flushTypes(false, false);
      fixture.detectChanges();

      saveDraftButton().click();

      const req = httpMock.expectOne(ORDERS_URL);
      expect(req.request.body).toEqual({
        customerReference: null,
        items: [{ product: '/api/v1/products/1', quantity: 2 }],
        isDraft: true,
        billingAddress: '',
        shippingAddress: '',
        shippingAddressId: null,
        paymentType: null,
        deliveryType: null,
        onBehalfOfClient: null
      });
      req.flush({ id: 90, orderNumber: 'ORD-90', isDraft: true });
    });

    it('keeps the cart and shows a message when saving the draft fails', () => {
      initReadyCustomer();

      saveDraftButton().click();
      httpMock.expectOne(ORDERS_URL).flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(text('.checkout__error')).toBe('Failed to save draft. Please try again.');
      expect(notification.error).toHaveBeenCalledWith('Failed to save draft. Please try again.');
      expect(cart.cartItems().length).toBe(2);
      expect(navigate).not.toHaveBeenCalled();
      expect(placeOrderButton().disabled).toBeFalse();
    });
  });

  describe('agent checkout for several customers', () => {
    it('loads the addresses of each managed client and prices delivery per customer', () => {
      setup({ cart: [line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], user: user([USER_ROLES.CLIENT_AGENT]) });
      init();

      httpMock.expectNone(addressesUrl(5));
      flushAddresses(7, [address(71)]);
      flushAddresses(9, [address(91, { country: { id: 41, name: 'Switzerland', code: 'CH' } })]);
      flushTypes();
      flushDeliveryCost(40, 1, 10);
      flushDeliveryCost(41, 1.5, 12.5);

      expect(component.shippingCost()).toBe(22.5);
    });

    it('renders one section per customer with its lines, addresses, shipping cost and weight', () => {
      initReadyAgent();

      expect(texts('.checkout__group-header')).toEqual(['Customer: Client 7 (C7) 1', 'Customer: Client 9 (C9) 1']);
      const footers = Array.from(el().querySelectorAll('.checkout__group-footer'));
      const field = (footer: Element, index: number) => textOf(footer.querySelectorAll('.checkout__group-field')[index]);

      expect(field(footers[0], 0)).toBe('Billing address Bill 7, Vienna, Austria');
      expect(field(footers[0], 1)).toBe('Shipping address Ship 7, Vienna, Austria');
      expect(field(footers[0], 2)).toBe('Delivery € 10,00 1.00 kg');
      expect(field(footers[1], 0)).toBe('Billing address No billing address on file');
      expect(field(footers[1], 1)).toBe('Shipping address Ship 9, Bern, Switzerland');
      expect(field(footers[1], 2)).toBe('Delivery € 12,50 1.50 kg');
      expect(el().querySelector('.checkout__shipping-address')).toBeNull();
    });

    it('sums delivery, lists it per customer and adds no tax', () => {
      initReadyAgent();

      expect(summaryRows()).toEqual([
        'Total weight 2.50 kg',
        'Subtotal € 200,00',
        'Delivery € 22,50',
        'Delivery for Client 7 € 10,00',
        'Delivery for Client 9 € 12,50',
        'Total value without 20 % VAT € 222,50'
      ]);
    });

    it('posts one group per customer to the batch checkout endpoint', () => {
      initReadyAgent();
      typeReference('AG-9');

      placeOrderButton().click();

      httpMock.expectNone(ORDERS_URL);
      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      expect(req.request.body).toEqual({
        isDraft: false,
        customerReference: 'AG-9',
        notes: null,
        paymentType: '/api/v1/payment_types/3',
        deliveryType: '/api/v1/delivery_types/4',
        cartKey: cart.cartKey(),
        groups: [
          {
            onBehalfOfClient: '/api/v1/clients/7',
            shippingAddressId: 71,
            billingAddressId: 70,
            items: [{ product: '/api/v1/products/1', quantity: 2 }],
            // 2 x 90,00 + 10,00 delivery
            expectedTotal: 190
          },
          {
            onBehalfOfClient: '/api/v1/clients/9',
            shippingAddressId: 91,
            billingAddressId: null,
            items: [{ product: '/api/v1/products/2', quantity: 1 }],
            // 20,00 + 12,50 delivery
            expectedTotal: 32.5
          }
        ]
      });
      req.flush({ checkoutReference: 'CHK-1', orders: [{ id: 101, orderNumber: 'ORD-101' }, { id: 102, orderNumber: 'ORD-102' }] });
    });

    it('opens the success page with every created order and the checkout reference', () => {
      initReadyAgent();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush({
        checkoutReference: 'CHK-1',
        orders: [{ id: 101, orderNumber: 'ORD-101' }, { id: 102, orderNumber: '' }]
      });

      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/order-success'], {
        queryParams: { orderNumbers: 'ORD-101,102', orderIds: '101,102', checkoutReference: 'CHK-1' }
      });
      expect(cart.cartItems()).toEqual([]);
      expect(budget.refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the whole cart and shows the reason when the batch is rejected', () => {
      initReadyAgent();

      placeOrderButton().click();
      httpMock.expectOne(CHECKOUT_URL).flush(
        { detail: 'Purchase limit of Client 9 exceeded.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      fixture.detectChanges();

      expect(text('.checkout__sidebar > .checkout__error')).toBe('Purchase limit of Client 9 exceeded.');
      expect(cart.cartItems().length).toBe(2);
      expect(placeOrderButton().disabled).toBeFalse();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('blocks the order and warns in the section of a customer without a delivery address', () => {
      setup({ cart: [line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], user: user([USER_ROLES.CLIENT_AGENT]) });
      init();
      flushAddresses(7, [address(71)]);
      flushAddresses(9, [address(90, { isBilling: true, isDelivery: false })]);
      flushTypes();
      flushDeliveryCost(40, 1, 10);
      fixture.detectChanges();

      const footers = el().querySelectorAll('.checkout__group-footer');
      expect(footers[0].querySelector('.checkout__group-warning')).toBeNull();
      expect((footers[1].querySelector('.checkout__group-warning')?.textContent ?? '').trim()).toBe(
        'No delivery address is on file for this customer. The order cannot be placed until one is added.'
      );
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(AGENT_NO_ADDRESS_MESSAGE);

      component.onPlaceOrder();
      httpMock.expectNone(CHECKOUT_URL);
    });

    it('offers a retry in the section of a customer whose addresses could not be loaded', () => {
      setup({ cart: [line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], user: user([USER_ROLES.CLIENT_AGENT]) });
      init();
      flushAddresses(7, [address(71)]);
      httpMock.expectOne(addressesUrl(9)).flush('fail', { status: 500, statusText: 'Server Error' });
      flushTypes();
      flushDeliveryCost(40, 1, 10);
      fixture.detectChanges();

      const footers = el().querySelectorAll('.checkout__group-footer');
      expect(footers[0].querySelector('.checkout__address-error')).toBeNull();
      expect(textOf(footers[1].querySelector('.checkout__address-error'))).toBe('Could not load the addresses of this customer. Try again');
      expect(notice()).toBe(ADDRESS_LOAD_FAILED_MESSAGE);
      expect(placeOrderButton().disabled).toBeTrue();

      (footers[1].querySelector('.checkout__retry-btn') as HTMLButtonElement).click();
      flushAddresses(9, [address(91, { country: { id: 41, name: 'Switzerland', code: 'CH' } })]);
      flushDeliveryCost(41, 1.5, 12.5);
      fixture.detectChanges();

      expect(el().querySelector('.checkout__address-error')).toBeNull();
      expect(placeOrderButton().disabled).toBeFalse();
    });

    it('blocks the order and marks the customer whose shipping cost could not be calculated', () => {
      setup({ cart: [line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], user: user([USER_ROLES.CLIENT_AGENT]) });
      init();
      flushAddresses(7, [address(71)]);
      flushAddresses(9, [address(91, { country: { id: 41, name: 'Switzerland', code: 'CH' } })]);
      flushTypes();
      flushDeliveryCost(40, 1, 10);
      expectDeliveryCost(41, 1.5).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(summaryRows()).toContain('Delivery Shipping unavailable');
      expect(summaryRows()).toContain('Delivery for Client 7 € 10,00');
      expect(summaryRows()).toContain('Delivery for Client 9 unavailable');
      expect(placeOrderButton().disabled).toBeTrue();
      expect(notice()).toBe(SHIPPING_FAILED_MESSAGE);
    });

    it('lets the agent pick a shipping address per customer and re-prices only that customer', () => {
      setup({ cart: [line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], user: user([USER_ROLES.CLIENT_AGENT]) });
      init();
      flushAddresses(7, [address(71)]);
      flushAddresses(9, [
        address(91, { country: { id: 41, name: 'Switzerland', code: 'CH' } }),
        address(92, { street: 'Other 9', country: { id: 42, name: 'Germany', code: 'DE' } })
      ]);
      flushTypes();
      flushDeliveryCost(40, 1, 10);
      flushDeliveryCost(41, 1.5, 12.5);
      fixture.detectChanges();

      const select = el().querySelector('#shipping-address-9') as HTMLSelectElement;
      expect(el().querySelector('#shipping-address-7')).toBeNull();
      select.selectedIndex = 1;
      select.dispatchEvent(new Event('change'));
      flushDeliveryCost(42, 1.5, 20);
      fixture.detectChanges();

      expect(component.shippingCost()).toBe(30);

      placeOrderButton().click();
      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.groups.map((g: { shippingAddressId: number }) => g.shippingAddressId)).toEqual([71, 92]);
      req.flush({ checkoutReference: 'CHK-1', orders: [{ id: 101, orderNumber: 'ORD-101' }] });
    });

    it('re-prices only the customer whose line quantity changed', () => {
      initReadyAgent();

      component.onQuantityChange(component.cartItems()[1], 2);
      flushDeliveryCost(41, 3, 18);

      expect(component.shippingCost()).toBe(28);
    });

    it('drops the section of a customer whose last line is removed', () => {
      initReadyAgent();

      component.removeItem(component.cartItems()[1]);
      fixture.detectChanges();

      httpMock.expectNone(r => r.url === DELIVERY_COST_URL);
      expect(texts('.checkout__group-header')).toEqual(['Customer: Client 7 (C7) 1']);
      expect(summaryRows()).toEqual([
        'Total weight 1.00 kg',
        'Subtotal € 180,00',
        'Delivery € 10,00',
        'Total value without 20 % VAT € 190,00'
      ]);
      expect(placeOrderButton().disabled).toBeFalse();
    });

    it('orders lines without a customer for the own company, using the own company addresses', () => {
      setup({ cart: [line(P1, 2), line(P2, 1, CLIENT_9)], user: user([USER_ROLES.CLIENT_AGENT]) });
      init();
      flushAddresses(5, [BILLING, SHIPPING]);
      flushAddresses(9, [address(91)]);
      flushTypes();
      flushDeliveryCost(40, 1, 10);
      flushDeliveryCost(40, 1.5, 12.5);
      fixture.detectChanges();

      expect(texts('.checkout__group-header')).toEqual(['Customer: My Company 1', 'Customer: Client 9 (C9) 1']);

      placeOrderButton().click();
      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.groups).toEqual([
        { onBehalfOfClient: null, shippingAddressId: 12, billingAddressId: 11, items: [{ product: '/api/v1/products/1', quantity: 2 }], expectedTotal: 190 },
        { onBehalfOfClient: '/api/v1/clients/9', shippingAddressId: 91, billingAddressId: null, items: [{ product: '/api/v1/products/2', quantity: 1 }], expectedTotal: 32.5 }
      ]);
      req.flush({ checkoutReference: 'CHK-2', orders: [{ id: 1, orderNumber: 'A' }, { id: 2, orderNumber: 'B' }] });
    });

    it('saves a draft through the batch endpoint and returns to the product list', () => {
      initReadyAgent();

      saveDraftButton().click();

      const req = httpMock.expectOne(CHECKOUT_URL);
      expect(req.request.body.isDraft).toBeTrue();
      // A draft charges nothing: no cart key, no totals to hold it to.
      expect(req.request.body.cartKey).toBeUndefined();
      expect(req.request.body.groups.every((g: object) => !('expectedTotal' in g))).toBeTrue();
      expect(req.request.body.groups.map((g: { onBehalfOfClient: string }) => g.onBehalfOfClient)).toEqual([
        '/api/v1/clients/7',
        '/api/v1/clients/9'
      ]);
      req.flush({ checkoutReference: 'CHK-3', orders: [] });

      expect(cart.cartItems()).toEqual([]);
      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
    });
  });
});
