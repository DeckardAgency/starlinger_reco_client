import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { CartComponent } from './cart.component';
import { AuthService } from '@core/auth/auth.service';
import { CartItem, CartService } from '@core/services/cart.service';
import { CartRefreshResult, CartRefreshService } from '@core/services/cart-refresh.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { AddressService } from '@core/services/http/address.service';
import { LoggerService } from '@core/services/logger.service';
import { USER_ROLES, User } from '@core/models/auth.model';
import { ClientAddress } from '@core/models/client.model';
import { ShopProduct } from '@core/models/shop-product.model';

const API = `${environment.apiBaseUrl}/api/v1`;
const ORDERS_URL = `${API}/orders`;
const DELIVERY_COST_URL = `${API}/delivery-cost/calculate`;
const ADDRESSES_URL = `${API}/clients/5/addresses`;

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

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
    country: { id: 40, name: 'Austria', code: 'AT' },
    ...overrides
  };
}

function user(roles: string[], withClient = true): User {
  return {
    id: 1,
    email: 'buyer@example.com',
    roles,
    firstName: 'Bea',
    lastName: 'Buyer',
    ...(withClient
      ? { client: { '@id': '/api/v1/clients/5', '@type': 'Client', id: 5, name: 'Own Co', code: 'OWN', isActive: true, isArchived: false } }
      : {})
  };
}

// 2 x P1 (100.00 list, 90.00 discounted, 0.5 kg) and 1 x P2 (20.00, 1.5 kg): subtotal 200.00, 2.5 kg.
const P1 = product(1, { price: 100, weight: '0,5 kg', discountPercent: 10, discountedPrice: 90, hasDiscount: true });
const P2 = product(2, { price: 20, weight: '1.5', discountPercent: 0, discountedPrice: 20 });
const CLIENT_7 = { id: 7, name: 'Client 7', code: 'C7' };
const CLIENT_9 = { id: 9, name: 'Client 9', code: 'C9' };
const BILLING = address(11, { street: 'Bill St 1', isBilling: true, isDelivery: false });
const SHIPPING = address(12, { street: 'Ship St 2', city: 'Linz' });

const UNCHANGED: CartRefreshResult = { priceChanges: [], unavailable: [], weightChanged: false };

describe('CartComponent', () => {
  let fixture: ComponentFixture<CartComponent>;
  let component: CartComponent;
  let httpMock: HttpTestingController;
  let cart: CartService;
  let wishlist: WishlistService;
  let navigate: jasmine.Spy;
  let refresh: jasmine.SpyObj<CartRefreshService>;

  function setup(options: { cart: CartItem[]; user?: User }): void {
    const currentUser = options.user ?? user([USER_ROLES.CLIENT]);
    localStorage.setItem('cart_items', JSON.stringify(options.cart));

    const auth = {
      hasRole: (role: string) => currentUser.roles.includes(role),
      getCurrentUser: () => currentUser,
      getClientInfo: () => null,
      sessionEnded$: EMPTY,
      currentUser$: of(currentUser)
    };
    const quietLogger = jasmine.createSpyObj('ScopedLogger', ['debug', 'info', 'warn', 'error']);
    const logger = jasmine.createSpyObj('LoggerService', ['debug', 'info', 'warn', 'error', 'createLogger']);
    logger.createLogger.and.returnValue(quietLogger);
    // Reloading the products is CartRefreshService's own spec; here: what the cart does with the result.
    refresh = jasmine.createSpyObj<CartRefreshService>('CartRefreshService', ['refresh', 'review', 'hasChanges']);
    refresh.refresh.and.returnValue(of(UNCHANGED));
    refresh.review.and.resolveTo(false);

    TestBed.configureTestingModule({
      imports: [CartComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth },
        { provide: AgentClientSelectionService, useValue: { getSelectedClient: () => null, selectedClient$: of(null) } },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['success', 'error', 'info', 'warning']) },
        { provide: LoggerService, useValue: logger },
        { provide: CartRefreshService, useValue: refresh }
      ]
    });

    httpMock = TestBed.inject(HttpTestingController);
    cart = TestBed.inject(CartService);
    wishlist = TestBed.inject(WishlistService);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(CartComponent);
    component = fixture.componentInstance;
  }

  function flushAddresses(addresses: ClientAddress[]): void {
    httpMock.expectOne(ADDRESSES_URL).flush({ member: addresses, totalItems: addresses.length });
  }

  function flushDeliveryCost(countryId: number, weight: number, totalShippingCost: number): void {
    httpMock.expectOne(r =>
      r.url === DELIVERY_COST_URL &&
      r.params.get('countryId') === String(countryId) &&
      r.params.get('weight') === String(weight)
    ).flush({ totalShippingCost });
  }

  /** Customer cart with addresses loaded and shipping priced at 25.50. */
  function initReady(items: CartItem[] = [line(P1, 2), line(P2, 1)], currentUser?: User): void {
    setup({ cart: items, user: currentUser });
    fixture.detectChanges();
    flushAddresses([BILLING, SHIPPING]);
    const weight = items.reduce((sum, item) => sum + parseFloat((item.product.weight ?? '0').replace(',', '.')) * item.quantity, 0);
    flushDeliveryCost(40, weight, 25.5);
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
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
  const texts = (selector: string): string[] => Array.from(el().querySelectorAll(selector)).map(node => textOf(node));
  const summaryRows = (): string[] => texts('.cart-sheet__summary-row');
  const checkoutButton = (): HTMLButtonElement => el().querySelector('.cart-sheet__btn--checkout') as HTMLButtonElement;
  const draftButton = (): HTMLButtonElement => el().querySelector('.cart-sheet__btn--draft') as HTMLButtonElement;
  const cards = (): Element[] => Array.from(el().querySelectorAll('.cart-item'));
  /** The stored lines; a cart stored before it had a key is a plain array. */
  const storedCart = (): CartItem[] => {
    const stored = JSON.parse(localStorage.getItem('cart_items') ?? '[]');
    return Array.isArray(stored) ? stored : stored.items;
  };

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    fixture?.destroy();
    httpMock.verify();
    localStorage.clear();
  });

  describe('lines and totals', () => {
    it('lists each line with code, name and line price, discounted lines with both prices', () => {
      initReady();

      expect(cards().length).toBe(2);
      expect(textOf(cards()[0].querySelector('.cart-item__code'))).toBe('P1');
      expect(textOf(cards()[0].querySelector('.cart-item__name'))).toBe('Product 1');
      expect(Array.from(cards()[0].querySelectorAll('.cart-item__price')).map(textOf)).toEqual(['€ 200,00', '€ 180,00']);
      expect(cards()[0].querySelector('.cart-item__price--original')?.textContent).toBe('€ 200,00');
      expect(Array.from(cards()[1].querySelectorAll('.cart-item__price')).map(textOf)).toEqual(['€ 20,00']);
      expect(textOf(el().querySelector('.cart-sheet__count'))).toBe('3');
    });

    it('requests the delivery cost for the country of the active delivery address and the cart weight', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      fixture.detectChanges();

      expect(summaryRows()[1]).toBe('Delivery ...');
      flushAddresses([address(9, { isActive: false }), BILLING, SHIPPING]);
      flushDeliveryCost(40, 2.5, 25.5);
      fixture.detectChanges();

      expect(component.billingAddress()).toBe('Bill St 1, Vienna, Austria');
      expect(component.shippingAddress()).toBe('Ship St 2, Linz, Austria');
      expect(summaryRows()).toEqual(['Subtotal € 200,00', 'Delivery € 25,50', 'Total value without 20 % VAT € 225,50']);
    });

    it('totals the discounted prices plus shipping', () => {
      initReady();

      expect(component.subtotal()).toBe(200);
      expect(component.total()).toBe(225.5);
    });

    it('rounds each line to cents before summing, as the order is charged', () => {
      // 0,335 x 3 = 1,005 is charged 1,01 per line: 3,03, not 3,015 shown as 3,02.
      const cheap = (id: number) => product(id, { price: 0.335, discountedPrice: 0.335, weight: '0' });
      initReady([line(cheap(1), 3), line(cheap(2), 3), line(cheap(3), 3)]);

      expect(Array.from(cards()[0].querySelectorAll('.cart-item__price')).map(textOf)).toEqual(['€ 1,01']);
      expect(component.subtotal()).toBe(3.03);
      expect(component.total()).toBe(28.53);
    });

    it('shows zero shipping and total for an empty cart and disables checkout', () => {
      initReady([]);

      expect(summaryRows()).toEqual(['Subtotal € 0,00', 'Delivery € 0,00', 'Total value without 20 % VAT € 0,00']);
      expect(checkoutButton().disabled).toBeTrue();
      expect(cards().length).toBe(0);
    });

    it('enables checkout as soon as the cart has a line', () => {
      initReady();

      expect(checkoutButton().disabled).toBeFalse();
    });

    it('marks a line whose product is currently not available', () => {
      initReady([line(P1, 2), line(product(2, { price: 20, weight: '1.5', inStock: false }), 1)]);

      expect(cards()[0].querySelector('.cart-item__stock-badge')).toBeNull();
      expect(textOf(cards()[1].querySelector('.cart-item__stock-badge'))).toBe('Currently not available');
    });

    it('prices no delivery when the company has no active delivery address', () => {
      setup({ cart: [line(P1, 2)] });
      fixture.detectChanges();
      flushAddresses([BILLING]);
      fixture.detectChanges();

      httpMock.expectNone(r => r.url === DELIVERY_COST_URL);
      expect(summaryRows()).toEqual(['Subtotal € 180,00', 'Delivery € 0,00', 'Total value without 20 % VAT € 180,00']);
    });

    it('prices no delivery when the delivery address has no country', () => {
      setup({ cart: [line(P1, 2)] });
      fixture.detectChanges();
      flushAddresses([address(12, { country: undefined })]);
      fixture.detectChanges();

      httpMock.expectNone(r => r.url === DELIVERY_COST_URL);
      expect(component.isLoadingShipping()).toBeFalse();
      expect(summaryRows()[1]).toBe('Delivery Shipping unavailable');
    });

    it('requests no addresses for a user without a company', () => {
      setup({ cart: [line(P1, 2)], user: user([USER_ROLES.CLIENT], false) });
      fixture.detectChanges();

      httpMock.expectNone(ADDRESSES_URL);
      expect(summaryRows()).toEqual(['Subtotal € 180,00', 'Delivery € 0,00', 'Total value without 20 % VAT € 180,00']);
    });

    it('stops the shipping placeholder and shows an error toast when the address stream fails', () => {
      setup({ cart: [line(P1, 2)] });
      spyOn(TestBed.inject(AddressService), 'getAddressesByClient').and.returnValue(throwError(() => new Error('boom')));
      fixture.detectChanges();

      expect(component.isLoadingShipping()).toBeFalse();
      expect(el().querySelector('ui-toast')?.textContent).toContain('Could not load your addresses. Please try again.');
      expect(el().querySelector('ui-toast')?.textContent).toContain('Error');
    });

    it('does not present a failed delivery cost calculation as free shipping', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      fixture.detectChanges();
      flushAddresses([BILLING, SHIPPING]);
      httpMock.expectOne(r => r.url === DELIVERY_COST_URL).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(summaryRows()[1]).not.toBe('Delivery € 0,00');
      expect(summaryRows()).toEqual(['Subtotal € 200,00', 'Delivery Shipping unavailable', 'Total value without 20 % VAT € 200,00']);
    });

    it('shows the price again once a later calculation succeeds', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      fixture.detectChanges();
      flushAddresses([BILLING, SHIPPING]);
      httpMock.expectOne(r => r.url === DELIVERY_COST_URL).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      (cards()[0].querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      flushDeliveryCost(40, 3, 30);
      fixture.detectChanges();

      expect(summaryRows()[1]).toBe('Delivery € 30,00');
    });

    it('keeps the cost of the latest quantity when two calculations overlap', () => {
      initReady();
      const increment = () => (cards()[0].querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();

      increment();
      increment();
      const older = httpMock.expectOne(r => r.url === DELIVERY_COST_URL && r.params.get('weight') === '3');
      flushDeliveryCost(40, 3.5, 35);
      fixture.detectChanges();

      expect(older.cancelled).toBeTrue();
      expect(summaryRows()[1]).toBe('Delivery € 35,00');
    });
  });

  describe("today's prices", () => {
    it('reloads the products when the cart opens and shows what changed', () => {
      initReady();

      expect(refresh.refresh).toHaveBeenCalledTimes(1);
      expect(refresh.review).toHaveBeenCalledOnceWith(UNCHANGED);
    });

    it('prices delivery again when the products weigh something else now', () => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      const reloaded = new Subject<CartRefreshResult | null>();
      refresh.refresh.and.returnValue(reloaded);
      fixture.detectChanges();
      flushAddresses([BILLING, SHIPPING]);
      flushDeliveryCost(40, 2.5, 25.5);

      reloaded.next({ ...UNCHANGED, weightChanged: true });

      flushDeliveryCost(40, 2.5, 30);
      expect(component.shippingCost()).toBe(30);
    });

    it('prices delivery again once the unavailable lines were removed', fakeAsync(() => {
      setup({ cart: [line(P1, 2), line(P2, 1)] });
      let removed!: (value: boolean) => void;
      refresh.review.and.returnValue(new Promise(resolve => (removed = resolve)));
      fixture.detectChanges();
      flushAddresses([BILLING, SHIPPING]);
      flushDeliveryCost(40, 2.5, 25.5);

      cart.removeItem('cart-2-self');
      removed(true);
      tick();

      flushDeliveryCost(40, 1, 12);
      expect(component.shippingCost()).toBe(12);
    }));
  });

  describe('changing the cart', () => {
    it('raises the quantity, re-prices delivery and updates the totals', () => {
      initReady();

      (cards()[0].querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      flushDeliveryCost(40, 3, 30);
      fixture.detectChanges();

      expect(cart.cartItems()[0].quantity).toBe(3);
      expect(storedCart()[0].quantity).toBe(3);
      expect(Array.from(cards()[0].querySelectorAll('.cart-item__price')).map(textOf)).toEqual(['€ 300,00', '€ 270,00']);
      expect(summaryRows()).toEqual(['Subtotal € 290,00', 'Delivery € 30,00', 'Total value without 20 % VAT € 320,00']);
    });

    it('lowers the quantity down to one and no further', () => {
      initReady();

      const decrement = () => cards()[0].querySelector('.ui-quantity-selector__btn--decrement') as HTMLButtonElement;
      decrement().click();
      flushDeliveryCost(40, 2, 20);
      fixture.detectChanges();

      expect(cart.cartItems()[0].quantity).toBe(1);
      expect(decrement().disabled).toBeTrue();
    });

    it('changes the quantity in order steps for a product with a step', () => {
      initReady([line(product(3, { price: 4, qtyStep: 5, weight: '1' }), 5)]);

      (cards()[0].querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      flushDeliveryCost(40, 10, 30);

      expect(cart.cartItems()[0].quantity).toBe(10);
    });

    it('steps the quantity through the increment and decrement helpers', () => {
      initReady();

      component.incrementQuantity(cart.cartItems()[1]);
      flushDeliveryCost(40, 4, 30);
      expect(cart.cartItems()[1].quantity).toBe(2);

      component.decrementQuantity(cart.cartItems()[1]);
      flushDeliveryCost(40, 2.5, 25.5);
      component.decrementQuantity(cart.cartItems()[1]);
      flushDeliveryCost(40, 2.5, 25.5);
      expect(cart.cartItems()[1].quantity).toBe(1);
    });

    it('removes a line, re-prices delivery and persists the cart', () => {
      initReady();

      (cards()[0].querySelector('.cart-item__delete') as HTMLButtonElement).click();
      flushDeliveryCost(40, 1.5, 15);
      fixture.detectChanges();

      expect(cart.cartItems().map(i => i.product.code)).toEqual(['P2']);
      expect(storedCart().length).toBe(1);
      expect(summaryRows()).toEqual(['Subtotal € 20,00', 'Delivery € 15,00', 'Total value without 20 % VAT € 35,00']);
    });

    it('disables checkout after the last line is removed', () => {
      initReady([line(P2, 1)]);

      (cards()[0].querySelector('.cart-item__delete') as HTMLButtonElement).click();
      flushDeliveryCost(40, 0, 9);
      fixture.detectChanges();

      expect(checkoutButton().disabled).toBeTrue();
      expect(summaryRows()).toEqual(['Subtotal € 0,00', 'Delivery € 0,00', 'Total value without 20 % VAT € 0,00']);
    });

    it('tells the user when a typed quantity was adjusted to the order step', fakeAsync(() => {
      initReady();

      fixture.debugElement.query(By.css('ui-quantity-selector'))
        .triggerEventHandler('quantityAdjusted', { original: 7, adjusted: 10, step: 5 });
      fixture.detectChanges();

      expect(el().querySelector('ui-toast')?.textContent).toContain('Quantity adjusted to 10 to match the minimum step of 5.');

      tick(3000);
      fixture.detectChanges();
      expect(el().querySelector('ui-toast')).toBeNull();
    }));

    it('adds a line to the wishlist when marked as favorite and removes it when unmarked', () => {
      initReady();
      const favorite = () => fixture.debugElement.query(By.css('ui-favorite-button'));

      favorite().triggerEventHandler('toggleFavorite', true);
      fixture.detectChanges();

      expect(cart.cartItems()[0].isFavorite).toBeTrue();
      expect(wishlist.wishlistItems()).toEqual([jasmine.objectContaining({ productId: 1, productCode: 'P1', price: 100, quantity: 1 })]);

      favorite().triggerEventHandler('toggleFavorite', false);

      expect(cart.cartItems()[0].isFavorite).toBeFalse();
      expect(wishlist.wishlistItems()).toEqual([]);
    });
  });

  describe('VAT wording of the total', () => {
    function vatExemptUser(roles: string[]): User {
      const u = user(roles);
      return { ...u, client: { ...u.client!, vatExempt: true } };
    }

    it('says "Total value" for a company that pays no VAT', () => {
      initReady([line(P1, 2), line(P2, 1)], vatExemptUser([USER_ROLES.CLIENT]));

      expect(summaryRows()).toEqual(['Subtotal € 200,00', 'Delivery € 25,50', 'Total value € 225,50']);
    });

    it('goes by the customers an agent orders for, not the agent\'s own company', () => {
      const exempt7 = { ...line(P1, 2, CLIENT_7), clientVatExempt: true };
      const exempt9 = { ...line(P2, 1, CLIENT_9), clientVatExempt: true };
      initReady([exempt7, exempt9], user([USER_ROLES.CLIENT_AGENT]));
      expect(summaryRows()[2]).toBe('Total value € 225,50');
    });

    it('names the VAT as soon as one customer in an agent\'s cart pays it', () => {
      const exempt7 = { ...line(P1, 2, CLIENT_7), clientVatExempt: true };
      initReady([exempt7, { ...line(P2, 1, CLIENT_9), clientVatExempt: false }], vatExemptUser([USER_ROLES.CLIENT_AGENT]));
      expect(summaryRows()[2]).toBe('Total value without 20 % VAT € 225,50');
    });
  });

  describe('agent cart', () => {
    const agent = user([USER_ROLES.CLIENT_AGENT]);

    it('groups the lines per customer with name, code and number of lines', () => {
      initReady([line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9), line(product(3, { price: 5 }), 4, CLIENT_7)], agent);

      expect(texts('.cart-group__header')).toEqual(['Customer: Client 7 (C7) 2', 'Customer: Client 9 (C9) 1']);
      const groups = el().querySelectorAll('.cart-group');
      expect(Array.from(groups[0].querySelectorAll('.cart-item__code')).map(textOf)).toEqual(['P1', 'P3']);
      expect(Array.from(groups[1].querySelectorAll('.cart-item__code')).map(textOf)).toEqual(['P2']);
    });

    it('puts lines without a customer into a "My Company" section', () => {
      initReady([line(P1, 2), line(P2, 1, CLIENT_9)], agent);

      expect(texts('.cart-group__header')).toEqual(['Customer: My Company 1', 'Customer: Client 9 (C9) 1']);
    });

    it('collapses and expands the section of a customer', () => {
      initReady([line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], agent);
      const header = () => el().querySelector('.cart-group__header') as HTMLButtonElement;

      header().click();
      fixture.detectChanges();
      expect(Array.from(el().querySelectorAll('.cart-item__code')).map(textOf)).toEqual(['P2']);
      expect(el().querySelector('.cart-group__chevron--collapsed')).not.toBeNull();

      header().click();
      fixture.detectChanges();
      expect(Array.from(el().querySelectorAll('.cart-item__code')).map(textOf)).toEqual(['P1', 'P2']);
    });

    it('keeps one total over all customers', () => {
      initReady([line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], agent);

      expect(textOf(el().querySelector('.cart-sheet__count'))).toBe('3');
      expect(summaryRows()).toEqual(['Subtotal € 200,00', 'Delivery € 25,50', 'Total value without 20 % VAT € 225,50']);
    });

    it('renders a flat list without customer sections for a regular customer', () => {
      initReady();

      expect(el().querySelector('.cart-group')).toBeNull();
    });

    it('keeps the customer of each line when an agent saves the cart as a draft', fakeAsync(() => {
      initReady([line(P1, 2, CLIENT_7), line(P2, 1, CLIENT_9)], agent);

      draftButton().click();

      const requests = httpMock.match(r => r.method === 'POST');
      expect(requests.length).toBe(1);
      const body = JSON.stringify(requests[0].request.body);
      expect(body).toContain('/api/v1/clients/7');
      expect(body).toContain('/api/v1/clients/9');
      expect(requests[0].request.url).toBe(`${ORDERS_URL}/checkout`);
      expect(requests[0].request.body).toEqual({
        isDraft: true,
        customerReference: null,
        notes: null,
        paymentType: null,
        deliveryType: null,
        groups: [
          { onBehalfOfClient: '/api/v1/clients/7', shippingAddressId: null, billingAddressId: null, items: [{ product: '/api/v1/products/1', quantity: 2 }] },
          { onBehalfOfClient: '/api/v1/clients/9', shippingAddressId: null, billingAddressId: null, items: [{ product: '/api/v1/products/2', quantity: 1 }] }
        ]
      });
      requests[0].flush({ checkoutReference: 'CHK-1', orders: [] });
      tick(1800);

      expect(cart.cartItems()).toEqual([]);
    }));

    it('shows the reason of the API when an agent draft is rejected', () => {
      initReady([line(P1, 2), line(P2, 1, CLIENT_9)], agent);

      draftButton().click();
      const req = httpMock.expectOne(`${ORDERS_URL}/checkout`);
      expect(req.request.body.groups[0].onBehalfOfClient).toBeNull();
      req.flush(
        { detail: 'groups[0]: agent companies order on behalf of their customers; set onBehalfOfClient to the customer.' },
        { status: 400, statusText: 'Bad Request' }
      );
      fixture.detectChanges();

      expect(el().querySelector('ui-toast')?.textContent).toContain('agent companies order on behalf of their customers');
      expect(cart.cartItems().length).toBe(2);
    });
  });

  describe('saving a draft', () => {
    function typeReference(value: string): void {
      const input = el().querySelector('.cart-sheet__reference-input') as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }

    it('posts the lines as a draft order with the addresses and the reference', fakeAsync(() => {
      initReady();
      typeReference('PO-9');

      draftButton().click();

      const req = httpMock.expectOne(ORDERS_URL);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      expect(req.request.body).toEqual({
        customerReference: 'PO-9',
        items: [
          { product: '/api/v1/products/1', quantity: 2 },
          { product: '/api/v1/products/2', quantity: 1 }
        ],
        isDraft: true,
        billingAddress: 'Bill St 1, Vienna, Austria',
        shippingAddress: 'Ship St 2, Linz, Austria'
      });
      req.flush({ id: 90, orderNumber: 'ORD-90', isDraft: true });
      tick(1800);
    }));

    it('sends no reference when the field is left empty', fakeAsync(() => {
      initReady();
      expect((el().querySelector('.cart-sheet__reference-input') as HTMLInputElement).value).toBe('');

      draftButton().click();

      const req = httpMock.expectOne(ORDERS_URL);
      expect(req.request.body.customerReference).toBeNull();
      expect('notes' in req.request.body).toBeFalse();
      req.flush({ id: 90 });
      tick(1800);
    }));

    it('clears the cart, confirms with a toast and closes the cart shortly after', fakeAsync(() => {
      initReady();
      const closed = jasmine.createSpy('close');
      component.close.subscribe(closed);
      cart.openCart();

      draftButton().click();
      httpMock.expectOne(ORDERS_URL).flush({ id: 90, orderNumber: 'ORD-90', isDraft: true });
      fixture.detectChanges();

      expect(cart.cartItems()).toEqual([]);
      expect(storedCart()).toEqual([]);
      expect(el().querySelector('ui-toast')?.textContent).toContain('Draft saved successfully.');
      expect(closed).not.toHaveBeenCalled();

      tick(1500);
      expect(component.isOpen()).toBeFalse();
      tick(300);
      expect(closed).toHaveBeenCalledTimes(1);
      expect(cart.isCartOpen()).toBeFalse();
    }));

    it('keeps the cart, shows an error toast and allows another attempt when saving fails', () => {
      initReady();

      draftButton().click();
      httpMock.expectOne(ORDERS_URL).flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(el().querySelector('ui-toast')?.textContent).toContain('Failed to save draft. Please try again.');
      expect(cart.cartItems().length).toBe(2);
      expect(component.isSavingDraft()).toBeFalse();
      expect(component.isOpen()).toBeTrue();

      draftButton().click();
      httpMock.expectOne(ORDERS_URL).flush(null, { status: 500, statusText: 'Server Error' });
    });

    it('sends the draft only once while the request is in flight', fakeAsync(() => {
      initReady();

      draftButton().click();
      draftButton().click();

      const requests = httpMock.match(ORDERS_URL);
      expect(requests.length).toBe(1);
      requests[0].flush({ id: 90 });
      tick(1800);
    }));

    it('sends nothing for an empty cart', () => {
      initReady([]);

      draftButton().click();

      httpMock.expectNone(ORDERS_URL);
      expect(component.isSavingDraft()).toBeFalse();
    });
  });

  describe('closing and navigation', () => {
    it('opens the checkout page and closes the cart after the slide-out', fakeAsync(() => {
      initReady();
      const closed = jasmine.createSpy('close');
      component.close.subscribe(closed);
      cart.openCart();

      checkoutButton().click();
      fixture.detectChanges();

      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/checkout']);
      expect(el().querySelector('.cart-overlay--open')).toBeNull();
      expect(closed).not.toHaveBeenCalled();

      tick(300);
      expect(closed).toHaveBeenCalledTimes(1);
      expect(cart.isCartOpen()).toBeFalse();
      expect(cart.cartItems().length).toBe(2);
    }));

    it('returns to the product list from the back button', fakeAsync(() => {
      initReady();

      (el().querySelector('.cart-sheet__btn--back') as HTMLButtonElement).click();
      tick(300);

      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
      expect(component.isOpen()).toBeFalse();
    }));

    it('closes from the close button without navigating', fakeAsync(() => {
      initReady();
      const closed = jasmine.createSpy('close');
      component.close.subscribe(closed);

      (el().querySelector('.cart-sheet__close') as HTMLButtonElement).click();
      tick(300);

      expect(closed).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    }));

    it('closes on a click on the backdrop but not on a click inside the sheet', fakeAsync(() => {
      initReady();
      const closed = jasmine.createSpy('close');
      component.close.subscribe(closed);

      (el().querySelector('.cart-sheet__header') as HTMLElement).click();
      tick(300);
      expect(closed).not.toHaveBeenCalled();
      expect(component.isOpen()).toBeTrue();

      (el().querySelector('.cart-overlay') as HTMLElement).click();
      tick(300);
      expect(closed).toHaveBeenCalledTimes(1);
    }));

    it('locks page scrolling while open and restores it when destroyed', () => {
      initReady();
      expect(document.body.style.overflow).toBe('hidden');

      fixture.destroy();
      expect(document.body.style.overflow).toBe('');
    });
  });
});
