import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { CartService } from './cart.service';
import { AuthService } from '@core/auth/auth.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { OrderLimitService } from '@core/services/http/order-limit.service';
import { USER_ROLES } from '@core/models/auth.model';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { ShopProduct } from '@core/models/shop-product.model';
import { Order } from '@core/models/order.model';

function product(id: number, qtyStep: number | null = 1, inStock = true): ShopProduct {
  return {
    id,
    code: `P${id}`,
    name: `Product ${id}`,
    price: 10,
    image: '',
    isFavorite: false,
    group: '',
    inStock,
    qtyStep,
  } as ShopProduct;
}

function managedClient(id: number): ManagedClientResponse {
  return { id, name: `Client ${id}`, code: `C${id}`, isActive: true, isArchived: false };
}

/** What each company ordered in the last 14 days: key 'self' or the client id, product id => quantity. */
let ordered: Record<string, Record<number, number>> = {};
const limitsStub = {
  ordered: (productId: number, clientId?: number) => ordered[clientId ? String(clientId) : 'self']?.[productId] ?? 0,
  load: () => undefined,
  refresh: () => undefined,
  clear: () => undefined,
};

function limited(id: number, quoteItemLimit: number): ShopProduct {
  return { ...product(id), quoteItemLimit } as ShopProduct;
}

describe('CartService (client-agent flow)', () => {
  let service: CartService;
  let authSpy: jasmine.SpyObj<AuthService>;
  let selectionSpy: jasmine.SpyObj<AgentClientSelectionService>;
  let notificationSpy: jasmine.SpyObj<NotificationService>;
  let sessionEnded$: Subject<void>;

  function setup(isAgent: boolean, selected: ManagedClientResponse | null = null): void {
    localStorage.clear();
    TestBed.resetTestingModule();

    sessionEnded$ = new Subject<void>();
    authSpy = jasmine.createSpyObj('AuthService', ['hasRole'], { sessionEnded$: sessionEnded$.asObservable() });
    authSpy.hasRole.and.callFake((role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT);

    selectionSpy = jasmine.createSpyObj('AgentClientSelectionService', ['getSelectedClient']);
    selectionSpy.getSelectedClient.and.returnValue(selected);

    notificationSpy = jasmine.createSpyObj('NotificationService', ['warning', 'success', 'info', 'error']);

    TestBed.configureTestingModule({
      providers: [
        CartService,
        { provide: AuthService, useValue: authSpy },
        { provide: AgentClientSelectionService, useValue: selectionSpy },
        { provide: NotificationService, useValue: notificationSpy },
        { provide: OrderLimitService, useValue: limitsStub },
      ],
    });
    service = TestBed.inject(CartService);
  }

  it('empties the cart (memory + storage) when the session ends', () => {
    setup(false);
    service.addItem(product(1), 2);
    service.openCart();
    expect(localStorage.getItem('cart_items')).toContain('P1');

    sessionEnded$.next();

    expect(service.cartItems()).toEqual([]);
    expect(service.isCartOpen()).toBeFalse();
    expect(localStorage.getItem('cart_items')).toBeNull();
  });

  it('lets a normal customer add items without a client stamp', () => {
    setup(false);

    const added = service.addItem(product(1), 1);

    expect(added).toBeTrue();
    expect(service.cartItems().length).toBe(1);
    expect(service.cartItems()[0].clientId).toBeUndefined();
    expect(notificationSpy.warning).not.toHaveBeenCalled();
  });

  it('refuses an out-of-stock product with a warning naming it', () => {
    setup(false);

    const added = service.addItem(product(1, 1, false), 1);

    expect(added).toBeFalse();
    expect(service.cartItems().length).toBe(0);
    expect(notificationSpy.warning).toHaveBeenCalledWith('P1 is currently not available.');
  });

  it('blocks an agent from adding when no client is selected', () => {
    setup(true, null);

    const added = service.addItem(product(1), 1);

    expect(added).toBeFalse();
    expect(service.cartItems().length).toBe(0);
    expect(notificationSpy.warning).toHaveBeenCalledTimes(1);
  });

  it('stamps the selected client onto the line for an agent', () => {
    setup(true, managedClient(7));

    const added = service.addItem(product(1), 1);

    expect(added).toBeTrue();
    const item = service.cartItems()[0];
    expect(item.clientId).toBe(7);
    expect(item.clientName).toBe('Client 7');
    expect(item.clientCode).toBe('C7');
  });

  it('merges quantity for the same product + same client', () => {
    setup(true, managedClient(7));

    service.addItem(product(1), 1);
    service.addItem(product(1), 1);

    expect(service.cartItems().length).toBe(1);
    expect(service.cartItems()[0].quantity).toBe(2);
  });

  it('keeps separate lines for the same product across different clients', () => {
    setup(true, managedClient(7));
    service.addItem(product(1), 1);

    // Agent switches the active client, then adds the same product again.
    selectionSpy.getSelectedClient.and.returnValue(managedClient(9));
    service.addItem(product(1), 1);

    expect(service.cartItems().length).toBe(2);
    expect(service.cartItems().map(i => i.clientId).sort()).toEqual([7, 9]);
  });
});

describe('CartService (quantities, persistence, drafts)', () => {
  let service: CartService;
  let notificationSpy: jasmine.SpyObj<NotificationService>;
  let sessionEnded$: Subject<void>;

  function setup(platformId: 'browser' | 'server' = 'browser'): void {
    sessionEnded$ = new Subject<void>();
    const authSpy = jasmine.createSpyObj('AuthService', ['hasRole'], { sessionEnded$: sessionEnded$.asObservable() });
    authSpy.hasRole.and.returnValue(false);
    const selectionSpy = jasmine.createSpyObj('AgentClientSelectionService', ['getSelectedClient']);
    selectionSpy.getSelectedClient.and.returnValue(null);
    notificationSpy = jasmine.createSpyObj('NotificationService', ['warning', 'success', 'info', 'error']);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platformId },
        { provide: AuthService, useValue: authSpy },
        { provide: AgentClientSelectionService, useValue: selectionSpy },
        { provide: NotificationService, useValue: notificationSpy },
        { provide: OrderLimitService, useValue: limitsStub },
      ],
    });
    service = TestBed.inject(CartService);
  }

  function stored(): { id: string; quantity: number }[] {
    return JSON.parse(localStorage.getItem('cart_items') ?? 'null');
  }

  function quantities(): number[] {
    return service.cartItems().map(item => item.quantity);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  describe('adding', () => {
    it('adds one piece by default and counts pieces, not lines', () => {
      setup();
      service.addItem(product(1));
      service.addItem(product(2), 3);

      expect(quantities()).toEqual([1, 3]);
      expect(service.itemCount).toBe(4);
      expect(service.cartItems()[0].id).toBe('cart-1-self');
    });

    it('raises a quantity below one to one', () => {
      setup();
      service.addItem(product(1), 0);
      service.addItem(product(2), -4);

      expect(quantities()).toEqual([1, 1]);
    });

    it('rounds up to the order step, with one step as the minimum', () => {
      setup();
      service.addItem(product(1, 5), 1);
      service.addItem(product(2, 5), 7);
      service.addItem(product(3, 5), 10);
      service.addItem(product(4, null), 3);

      expect(quantities()).toEqual([5, 10, 10, 3]);
    });

    it('keeps a merged line on the order step', () => {
      setup();
      service.addItem(product(1, 5), 5);
      service.addItem(product(1, 5), 3);

      expect(quantities()).toEqual([10]);
    });

    it('caps a line at the product limit and tells the user', () => {
      setup();
      service.addItem({ ...product(1), quoteItemLimit: 10 }, 25);

      expect(quantities()).toEqual([10]);
      expect(notificationSpy.warning).toHaveBeenCalledOnceWith('Maximum order quantity for P1 is 10.');
    });

    it('caps a merged line at the product limit', () => {
      setup();
      const limited = { ...product(1), quoteItemLimit: 10 };
      service.addItem(limited, 6);
      service.addItem(limited, 6);

      expect(quantities()).toEqual([10]);
    });

    it('caps a line without a product limit at 999999', () => {
      setup();
      service.addItem({ ...product(1), quoteItemLimit: 0 }, 5_000_000);

      expect(quantities()).toEqual([999999]);
      expect(notificationSpy.warning).toHaveBeenCalledOnceWith('Maximum order quantity for P1 is 999999.');
    });

    it('takes the discount percentage over from the product', () => {
      setup();
      service.addItem({ ...product(1), discountPercent: 15 });
      service.addItem(product(2));

      expect(service.cartItems().map(item => item.discountPercent)).toEqual([15, 0]);
    });
  });

  describe('changing lines', () => {
    it('updates the quantity of one line, respecting step and limit', () => {
      setup();
      service.addItem({ ...product(1, 5), quoteItemLimit: 20 }, 5);
      service.addItem(product(2), 1);

      service.updateQuantity('cart-1-self', 12);
      expect(quantities()).toEqual([15, 1]);

      service.updateQuantity('cart-1-self', 500);
      expect(quantities()).toEqual([20, 1]);
      expect(stored().map(item => item.quantity)).toEqual([20, 1]);
    });

    it('removes the line when the quantity drops to zero or below', () => {
      setup();
      service.addItem(product(1), 2);
      service.addItem(product(2), 2);

      service.updateQuantity('cart-1-self', 0);

      expect(service.cartItems().map(item => item.id)).toEqual(['cart-2-self']);
      expect(stored().map(item => item.id)).toEqual(['cart-2-self']);
    });

    it('removes a single line and leaves unknown ids alone', () => {
      setup();
      service.addItem(product(1));
      service.addItem(product(2));

      service.removeItem('cart-9-self');
      expect(service.cartItems().length).toBe(2);

      service.removeItem('cart-2-self');
      expect(service.cartItems().map(item => item.id)).toEqual(['cart-1-self']);
      expect(service.itemCount).toBe(1);
    });

    it('toggles the favourite flag of one line', () => {
      setup();
      service.addItem(product(1));
      service.addItem(product(2));

      service.toggleFavorite('cart-2-self');
      expect(service.cartItems().map(item => item.isFavorite)).toEqual([false, true]);

      service.toggleFavorite('cart-2-self');
      expect(service.cartItems().map(item => item.isFavorite)).toEqual([false, false]);
    });

    it('clearCart empties the cart and its stored copy', () => {
      setup();
      service.addItem(product(1), 2);

      service.clearCart();

      expect(service.cartItems()).toEqual([]);
      expect(service.itemCount).toBe(0);
      expect(stored()).toEqual([]);
    });

    it('opens and closes the cart popup', () => {
      setup();
      expect(service.isCartOpen()).toBeFalse();
      service.openCart();
      expect(service.isCartOpen()).toBeTrue();
      service.closeCart();
      expect(service.isCartOpen()).toBeFalse();
    });
  });

  describe('persistence', () => {
    it('restores the cart of the previous page load', () => {
      setup();
      service.addItem(product(1, 5), 10);
      service.addItem(product(2), 1);

      TestBed.resetTestingModule();
      setup();

      expect(service.cartItems().map(item => [item.product.code, item.quantity])).toEqual([['P1', 10], ['P2', 1]]);
      expect(service.itemCount).toBe(11);
    });

    it('normalizes a stored cart: quantity within 1 and the limit, missing stock flag means in stock', () => {
      const legacy = (id: number, quantity: number, extra: object = {}) => ({
        id: `cart-${id}-self`, quantity, isFavorite: false, discountPercent: 0,
        product: { id, code: `P${id}`, name: `Product ${id}`, price: 10, image: '', isFavorite: false, group: '', ...extra }
      });
      localStorage.setItem('cart_items', JSON.stringify([
        legacy(1, 0),
        legacy(2, 50, { quoteItemLimit: 20 }),
        legacy(3, 12345678),
        legacy(4, 2, { inStock: false })
      ]));

      setup();

      expect(quantities()).toEqual([1, 20, 999999, 2]);
      expect(service.cartItems().map(item => item.product.inStock)).toEqual([true, true, true, false]);
    });

    it('starts empty when the stored cart is unreadable', () => {
      localStorage.setItem('cart_items', '{broken');
      setup();
      expect(service.cartItems()).toEqual([]);
    });

    it('neither reads nor writes storage on the server', () => {
      localStorage.setItem('cart_items', JSON.stringify([{ id: 'cart-1-self', quantity: 2, product: product(1) }]));
      setup('server');
      expect(service.cartItems()).toEqual([]);

      service.addItem(product(2), 1);
      sessionEnded$.next();

      expect(service.cartItems()).toEqual([]);
      expect(stored().map(item => item.id)).toEqual(['cart-1-self']);
    });
  });

  describe('loading a draft order', () => {
    const draft = {
      id: 77,
      items: [
        { product: { id: 1, partNo: 'A-1', name: 'Valve', price: 12, qtyStep: 5 }, quantity: 10, unitPrice: 9.5 },
        { product: { id: 2, name: 'Seal', price: 3 }, quantity: 1, unitPrice: 0 },
        {
          product: { id: 1, partNo: 'A-1', name: 'Valve', price: 12 }, quantity: 2, unitPrice: 12,
          onBehalfOfClient: { id: 21, name: 'Customer 21', code: 'C21' }
        }
      ]
    } as unknown as Order;

    it('replaces the cart with the draft lines, using the order price over the list price', () => {
      setup();
      service.addItem(product(99), 4);

      service.loadFromDraft(draft);

      const items = service.cartItems();
      expect(items.map(item => item.id)).toEqual(['cart-1-self', 'cart-2-self', 'cart-1-21']);
      expect(items.map(item => item.quantity)).toEqual([10, 1, 2]);
      expect(items.map(item => item.product.price)).toEqual([9.5, 3, 12]);
      expect(items.map(item => item.product.code)).toEqual(['A-1', '', 'A-1']);
      expect(items[0].product.qtyStep).toBe(5);
      expect(items.every(item => item.product.inStock)).toBeTrue();
      expect(stored().map(item => item.id)).toEqual(['cart-1-self', 'cart-2-self', 'cart-1-21']);
    });

    it('keeps the customer an agent ordered a line for', () => {
      setup();
      service.loadFromDraft(draft);

      const [own, , delegated] = service.cartItems();
      expect(own.clientId).toBeUndefined();
      expect(delegated.clientId).toBe(21);
      expect(delegated.clientName).toBe('Customer 21');
      expect(delegated.clientCode).toBe('C21');
    });

    it('empties the cart for a draft without lines', () => {
      setup();
      service.addItem(product(1));

      service.loadFromDraft({ id: 78 } as unknown as Order);

      expect(service.cartItems()).toEqual([]);
    });
  });
});

describe('CartService (order limit over 14 days, as the old shop)', () => {
  let service: CartService;
  let notificationSpy: jasmine.SpyObj<NotificationService>;

  function setup(isAgent = false, selected: ManagedClientResponse | null = null): void {
    localStorage.clear();
    TestBed.resetTestingModule();
    const authSpy = jasmine.createSpyObj('AuthService', ['hasRole'], { sessionEnded$: new Subject<void>().asObservable() });
    authSpy.hasRole.and.callFake((role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT);
    const selectionSpy = jasmine.createSpyObj('AgentClientSelectionService', ['getSelectedClient']);
    selectionSpy.getSelectedClient.and.returnValue(selected);
    notificationSpy = jasmine.createSpyObj('NotificationService', ['warning', 'success', 'info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        CartService,
        { provide: AuthService, useValue: authSpy },
        { provide: AgentClientSelectionService, useValue: selectionSpy },
        { provide: NotificationService, useValue: notificationSpy },
        { provide: OrderLimitService, useValue: limitsStub },
      ],
    });
    service = TestBed.inject(CartService);
  }

  afterEach(() => {
    ordered = {};
    localStorage.clear();
  });

  it('caps a line at the limit minus what the company ordered in the last 14 days', () => {
    ordered = { self: { 1: 1 } };
    setup();

    expect(service.maxQuantity(limited(1, 2))).toBe(1);
    expect(service.addItem(limited(1, 2), 2)).toBeTrue();

    expect(service.cartItems()[0].quantity).toBe(1);
    expect(notificationSpy.warning).toHaveBeenCalledWith('You can order at most 1 more of P1 now: the limit is 2 per 14 days.');
  });

  it('refuses a product whose limit the company has used up', () => {
    ordered = { self: { 1: 2 } };
    setup();

    expect(service.addItem(limited(1, 2), 1)).toBeFalse();

    expect(service.cartItems()).toEqual([]);
    expect(notificationSpy.warning).toHaveBeenCalledWith('P1: the maximum of 2 per 14 days has already been ordered.');
  });

  it('does not let a line grow past what is left', () => {
    ordered = { self: { 1: 1 } };
    setup();
    service.addItem(limited(1, 3), 2);

    service.updateQuantity(service.cartItems()[0].id, 3);

    expect(service.cartItems()[0].quantity).toBe(2);
  });

  it('counts what the selected customer ordered when an agent adds', () => {
    ordered = { self: { 1: 2 }, '7': { 1: 1 } };
    setup(true, managedClient(7));

    expect(service.maxQuantity(limited(1, 2))).toBe(1);
    expect(service.addItem(limited(1, 2), 1)).toBeTrue();
    expect(service.cartItems()[0].clientId).toBe(7);
  });

  it('leaves products without a limit at the sanity cap', () => {
    setup();

    expect(service.maxQuantity(product(1))).toBe(999999);
  });
});
