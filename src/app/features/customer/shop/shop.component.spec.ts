import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { BehaviorSubject, EMPTY, Subject, of } from 'rxjs';
import { environment } from '@env/environment';
import { ShopComponent } from './shop.component';
import { AgentClientSelectComponent } from './agent-client-select/agent-client-select.component';
import { AuthService } from '@core/auth/auth.service';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { LoggerService } from '@core/services/logger.service';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { USER_ROLES } from '@core/models/auth.model';
import { Product } from '@core/models';
import { OrderLimitService } from '@core/services/http/order-limit.service';

const API = `${environment.apiBaseUrl}${environment.apiPath}`;
const PRODUCTS_URL = `${API}/products`;
const GROUPS_URL = `${API}/product_groups`;
const LINKS_URL = `${API}/product_product_links`;
const productUrl = (id: number) => `${PRODUCTS_URL}/${id}`;

const PLACEHOLDER = '/images/product-placeholder.svg';

@Component({ selector: 'app-agent-client-select', standalone: true, template: '' })
class AgentClientSelectStubComponent {}

/** Stands in for the browser observer so "the sentinel scrolled into view" is triggered by the test. */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  disconnected = false;
  constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void { this.disconnected = true; }
  takeRecords(): unknown[] { return []; }
  intersect(isIntersecting = true): void { this.callback([{ isIntersecting }]); }
}

function apiProduct(id: number, overrides: Partial<Product> = {}): Product {
  return {
    '@id': `/api/v1/products/${id}`,
    '@type': 'Product',
    id,
    name: `Product ${id}`,
    slug: `product-${id}`,
    partNo: `PN-${id}`,
    shortDescription: '',
    unit: 'pcs',
    price: 10,
    weight: '',
    technicalDescription: '',
    machineText: '',
    statistic: '',
    productGroupId: null,
    featuredImage: null,
    createdAt: '',
    updatedAt: '',
    imageGallery: [],
    documents: [],
    ...overrides
  };
}

function managedClient(id: number): ManagedClientResponse {
  return { id, name: `Client ${id}`, code: `C${id}`, isActive: true, isArchived: false };
}

function collection<T>(member: T[], totalItems = member.length): { member: T[]; totalItems: number } {
  return { member, totalItems };
}

describe('ShopComponent', () => {
  let fixture: ComponentFixture<ShopComponent>;
  let component: ShopComponent;
  let httpMock: HttpTestingController;
  let cart: CartService;
  let wishlist: WishlistService;
  let notification: jasmine.SpyObj<NotificationService>;
  let navigate: jasmine.Spy;
  let selectedClient$: BehaviorSubject<ManagedClientResponse | null>;
  let clientChanges$: Subject<ManagedClientResponse | null>;
  let originalObserver: typeof IntersectionObserver;

  function setup(options: { isAgent?: boolean; selected?: ManagedClientResponse | null; width?: number } = {}): void {
    const isAgent = options.isAgent ?? false;
    selectedClient$ = new BehaviorSubject<ManagedClientResponse | null>(options.selected ?? null);
    clientChanges$ = new Subject<ManagedClientResponse | null>();
    spyOnProperty(window, 'innerWidth').and.returnValue(options.width ?? 1440);

    const auth = {
      hasRole: (role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT,
      getCurrentUser: () => null,
      sessionEnded$: EMPTY,
      currentUser$: of(null)
    };
    const selection = {
      getSelectedClient: () => selectedClient$.value,
      selectedClient$: selectedClient$.asObservable(),
      selectedClientChanges$: clientChanges$.asObservable()
    };
    const quietLogger = jasmine.createSpyObj('ScopedLogger', ['debug', 'info', 'warn', 'error']);
    const logger = jasmine.createSpyObj('LoggerService', ['debug', 'info', 'warn', 'error', 'createLogger']);
    logger.createLogger.and.returnValue(quietLogger);
    notification = jasmine.createSpyObj('NotificationService', ['success', 'error', 'info', 'warning']);

    TestBed.configureTestingModule({
      imports: [ShopComponent],
      providers: [
        { provide: OrderLimitService, useValue: { ordered: () => 0, load: () => undefined, refresh: () => undefined, clear: () => undefined } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth },
        { provide: AgentClientSelectionService, useValue: selection },
        { provide: NotificationService, useValue: notification },
        { provide: LoggerService, useValue: logger }
      ]
    });
    TestBed.overrideComponent(ShopComponent, {
      remove: { imports: [AgentClientSelectComponent] },
      add: { imports: [AgentClientSelectStubComponent] }
    });

    httpMock = TestBed.inject(HttpTestingController);
    cart = TestBed.inject(CartService);
    wishlist = TestBed.inject(WishlistService);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(ShopComponent);
    component = fixture.componentInstance;
  }

  const listRequest = (): TestRequest => httpMock.expectOne(r => r.url === PRODUCTS_URL && r.params.has('page'));
  const groupsRequest = (): TestRequest => httpMock.expectOne(r => r.url === GROUPS_URL);
  const linksRequest = (parentId: number): TestRequest =>
    httpMock.expectOne(r => r.url === LINKS_URL && r.params.get('parentProductId') === String(parentId));

  const GROUPS = [
    { id: 3, name: 'Bearings', productGroupCode: 'BRG' },
    { id: 4, name: 'Belts', productGroupCode: 'BLT' }
  ];

  /** First render plus the initial products and product group responses. */
  function init(products: Product[], totalItems = products.length): void {
    fixture.detectChanges();
    listRequest().flush(collection(products, totalItems));
    groupsRequest().flush(collection(GROUPS));
    fixture.detectChanges();
  }

  /** Opens the detail panel of a listed product and answers its detail and links requests. */
  function openPanel(id: number, detail: Product, links: object[] = []): void {
    cardFor(id).click();
    linksRequest(id).flush(collection(links));
    httpMock.expectOne(productUrl(id)).flush(detail);
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
  const trimmed = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const cards = (): HTMLElement[] => Array.from(el().querySelectorAll('article.product-card'));
  const cardCodes = (): string[] => cards().map(card => trimmed(card.querySelector('.product-card__code')));
  const cardFor = (id: number): HTMLElement =>
    cards().find(card => trimmed(card.querySelector('.product-card__code')) === `PN-${id}`) as HTMLElement;
  const panel = (): HTMLElement | null => el().querySelector('.product-detail');
  const addButton = (): HTMLButtonElement => el().querySelector('.product-detail__add-btn') as HTMLButtonElement;
  const observer = (): FakeIntersectionObserver => FakeIntersectionObserver.instances[FakeIntersectionObserver.instances.length - 1];

  beforeEach(() => {
    localStorage.clear();
    FakeIntersectionObserver.instances = [];
    originalObserver = window.IntersectionObserver;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = FakeIntersectionObserver;
  });

  afterEach(() => {
    fixture?.destroy();
    httpMock.verify();
    window.IntersectionObserver = originalObserver;
    localStorage.clear();
  });

  describe('loading the product list', () => {
    it('requests the first page of products and the product groups', () => {
      setup();
      fixture.detectChanges();

      const products = listRequest();
      const groups = groupsRequest();
      expect(products.request.method).toBe('GET');
      expect(products.request.params.get('page')).toBe('1');
      expect(products.request.params.get('itemsPerPage')).toBe('30');
      expect(products.request.params.has('search')).toBeFalse();
      expect(products.request.params.keys().filter(key => key.startsWith('order['))).toEqual([]);
      expect(products.request.params.has('productGroupId[]')).toBeFalse();
      expect(products.request.headers.get('Accept')).toBe('application/ld+json');
      expect(groups.request.params.get('page')).toBe('1');
      expect(groups.request.params.get('itemsPerPage')).toBe('30');
      expect(component.isLoading()).toBeTrue();

      products.flush(collection([]));
      groups.flush(collection([]));
      expect(component.isLoading()).toBeFalse();
    });

    it('maps an API product to the shop product shown in the list', () => {
      setup();
      init([apiProduct(1, {
        name: 'Ball bearing',
        partNo: 'BB-100',
        price: 120,
        weight: '0,4 kg',
        productGroupId: 3,
        featuredImage: { '@id': '', '@type': '', id: 9, filename: 'bb.png', mimeType: 'image/png', filePath: '/uploads/bb.png', createdAt: '', updatedAt: '' },
        qtyStep: 5,
        quoteItemLimit: 50,
        hasDiscount: true,
        campaignDiscountPercent: 10,
        discountedPrice: 108,
        inStock: false,
        shortDescription: 'Short',
        technicalDescription: 'Tech'
      })]);

      expect(component.products()).toEqual([{
        id: 1,
        code: 'BB-100',
        name: 'Ball bearing',
        price: 120,
        image: `${environment.apiBaseUrl}/uploads/bb.png`,
        isFavorite: false,
        group: '3',
        technicalDescription: 'Tech',
        shortDescription: 'Short',
        weight: '0,4 kg',
        qtyStep: 5,
        quoteItemLimit: 50,
        inStock: false,
        hasDiscount: true,
        discountPercent: 10,
        discountedPrice: 108,
        customerPrice: false,
        hasOwnPrice: false,
        imageGallery: [],
        documents: []
      }]);
    });

    it('falls back to defaults for fields the API leaves out', () => {
      setup();
      init([apiProduct(2, { price: 15 })]);

      expect(component.products()[0]).toEqual(jasmine.objectContaining({
        image: PLACEHOLDER,
        group: '',
        weight: undefined,
        qtyStep: null,
        quoteItemLimit: null,
        inStock: true,
        hasDiscount: false,
        discountPercent: 0,
        discountedPrice: 15,
        hasOwnPrice: false
      }));
    });

    it('marks a part the company has its own price for', () => {
      setup();
      init([apiProduct(2, { hasCustomerPrice: true })]);

      expect(component.products()[0].hasOwnPrice).toBeTrue();
    });

    it('renders a card per product with code, name and price and the total count', () => {
      setup();
      init([
        apiProduct(1, { price: 120, hasDiscount: true, campaignDiscountPercent: 10, discountedPrice: 108 }),
        apiProduct(2, { price: 15 })
      ], 57);

      expect(trimmed(el().querySelector('.shop__count'))).toBe('57');
      expect(cardCodes()).toEqual(['PN-1', 'PN-2']);
      expect(trimmed(cards()[0].querySelector('.product-card__name'))).toBe('Product 1');
      expect(trimmed(cards()[0].querySelector('.product-card__price--original'))).toBe('€ 120,00');
      expect(trimmed(cards()[0].querySelector('.product-card__discount-badge'))).toBe('-10%');
      expect(trimmed(cards()[0].querySelector('.product-card__price--discounted'))).toBe('€ 108,00');
      expect(trimmed(cards()[1].querySelector('.product-card__price'))).toBe('€ 15,00');
      expect(cards()[1].querySelector('.product-card__discount-badge')).toBeNull();
    });

    it('marks products that are already on the wishlist as favorites', () => {
      localStorage.setItem('wishlist_items', JSON.stringify([
        { id: 1, productId: 2, productCode: 'PN-2', productName: 'Product 2', imageUrl: '', price: 10, quantity: 1, isFavorite: true }
      ]));
      setup();
      init([apiProduct(1), apiProduct(2)]);

      expect(component.products().map(p => p.isFavorite)).toEqual([false, true]);
    });

    it('shows the empty state when the API returns no products', () => {
      setup();
      init([]);

      expect(cards().length).toBe(0);
      expect(trimmed(el().querySelector('ui-empty-state .ui-empty-state__title'))).toBe('No products found');
      expect(trimmed(el().querySelector('.shop__count'))).toBe('0');
    });

    it('stops loading and shows no products when the initial request fails', () => {
      setup();
      fixture.detectChanges();
      listRequest().flush('fail', { status: 500, statusText: 'Server Error' });
      groupsRequest().flush(collection(GROUPS));
      fixture.detectChanges();

      expect(component.isLoading()).toBeFalse();
      expect(cards().length).toBe(0);
      expect(component.products()).toEqual([]);
      expect(el().querySelector('ui-empty-state .ui-empty-state__title')?.textContent?.trim()).toBe('Could not load the products');
      expect(el().textContent).not.toContain('No products found');

      (el().querySelector('ui-error-state .ui-empty-state__action') as HTMLButtonElement).click();
      listRequest().flush(collection([apiProduct(1)], 1));
      fixture.detectChanges();

      expect(el().querySelector('ui-error-state')).toBeNull();
      expect(cardCodes()).toEqual(['PN-1']);
    });

    it('still shows the products when only the product groups cannot be loaded', () => {
      setup();
      fixture.detectChanges();
      listRequest().flush(collection([apiProduct(1)], 1));
      groupsRequest().flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(cardCodes()).toEqual(['PN-1']);
    });
  });

  describe('search', () => {
    function type(value: string): void {
      const input = el().querySelector('.shop__search-input') as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }

    it('reloads page one with the search term after the typing pause and replaces the list', fakeAsync(() => {
      setup();
      init([apiProduct(1), apiProduct(2)], 2);

      type('be');
      tick(299);
      httpMock.expectNone(r => r.url === PRODUCTS_URL);
      type('bearing');
      tick(300);

      const req = listRequest();
      expect(req.request.params.get('search')).toBe('bearing');
      expect(req.request.params.get('page')).toBe('1');
      expect(req.request.params.get('itemsPerPage')).toBe('30');
      expect(component.isLoading()).toBeTrue();
      req.flush(collection([apiProduct(7)], 1));
      fixture.detectChanges();

      expect(cardCodes()).toEqual(['PN-7']);
      expect(trimmed(el().querySelector('.shop__count'))).toBe('1');
      expect(component.isLoading()).toBeFalse();
    }));

    it('sends no request when the term is unchanged after the pause', fakeAsync(() => {
      setup();
      init([apiProduct(1)]);

      type('bearing');
      tick(300);
      listRequest().flush(collection([apiProduct(7)]));
      type('bearing');
      tick(300);

      httpMock.expectNone(r => r.url === PRODUCTS_URL);
      expect(component.searchQuery()).toBe('bearing');
    }));

    it('drops the search parameter when the field is cleared', fakeAsync(() => {
      setup();
      init([apiProduct(1)]);
      type('bearing');
      tick(300);
      listRequest().flush(collection([]));

      type('');
      tick(300);

      const req = listRequest();
      expect(req.request.params.has('search')).toBeFalse();
      req.flush(collection([apiProduct(1)]));
    }));

    it('searches only from two characters and keeps the field as typed', fakeAsync(() => {
      setup();
      init([apiProduct(1)]);
      const input = el().querySelector('.shop__search-input') as HTMLInputElement;
      expect(input.placeholder).toBe('Search part number, name or description');

      type('b');
      tick(300);
      fixture.detectChanges();
      httpMock.expectNone(r => r.url === PRODUCTS_URL);

      type(' be ');
      tick(300);
      const search = listRequest();
      expect(search.request.params.get('search')).toBe('be');
      search.flush(collection([apiProduct(7)]));
      fixture.detectChanges();
      tick();

      // Back to one character: the whole list again, the letter stays in the field.
      type('b');
      tick(300);
      const all = listRequest();
      expect(all.request.params.has('search')).toBeFalse();
      all.flush(collection([apiProduct(1)]));
      fixture.detectChanges();
      tick();
      expect(input.value).toBe('b');
    }));

    it('keeps the current list and stops loading when a search request fails', fakeAsync(() => {
      setup();
      init([apiProduct(1)]);

      type('bearing');
      tick(300);
      listRequest().flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(component.isLoading()).toBeFalse();
      expect(cardCodes()).toEqual(['PN-1']);
      expect(el().querySelector('ui-error-state')).toBeNull();
      expect(notification.error).toHaveBeenCalledOnceWith('The products could not be loaded. Please try again.');
    }));

    it('keeps the results of a search that was started before the initial list arrived', fakeAsync(() => {
      setup();
      fixture.detectChanges();
      const initial = listRequest();
      groupsRequest().flush(collection(GROUPS));

      type('bearing');
      tick(300);
      const search = httpMock.expectOne(r => r.url === PRODUCTS_URL && r.params.get('search') === 'bearing');
      search.flush(collection([apiProduct(7)], 1));
      if (!initial.cancelled) {
        initial.flush(collection([apiProduct(1), apiProduct(2)], 2));
      }

      expect(component.products().map(p => p.id)).toEqual([7]);
    }));
  });

  describe('infinite scroll', () => {
    it('loads the next page when the end of the list scrolls into view and appends it', () => {
      setup();
      init([apiProduct(1), apiProduct(2)], 3);

      observer().intersect();
      fixture.detectChanges();
      expect(trimmed(el().querySelector('.shop__loading-text'))).toBe('Loading more products...');

      const req = listRequest();
      expect(req.request.params.get('page')).toBe('2');
      expect(req.request.params.get('itemsPerPage')).toBe('30');
      req.flush(collection([apiProduct(3)], 3));
      fixture.detectChanges();

      expect(cardCodes()).toEqual(['PN-1', 'PN-2', 'PN-3']);
      expect(component.currentPage()).toBe(2);
      expect(el().querySelector('.shop__loading-text')).toBeNull();
    });

    it('requests nothing once every product is loaded', () => {
      setup();
      init([apiProduct(1), apiProduct(2)], 2);

      observer().intersect();

      httpMock.expectNone(r => r.url === PRODUCTS_URL);
      expect(component.hasMore()).toBeFalse();
    });

    it('requests nothing when the sentinel leaves the view or a page is already loading', () => {
      setup();
      init([apiProduct(1)], 3);

      observer().intersect(false);
      httpMock.expectNone(r => r.url === PRODUCTS_URL);

      observer().intersect();
      observer().intersect();
      const requests = httpMock.match(r => r.url === PRODUCTS_URL);
      expect(requests.length).toBe(1);
      requests[0].flush(collection([apiProduct(2)], 3));
    });

    it('keeps the search term for the following pages', fakeAsync(() => {
      setup();
      init([apiProduct(1)], 1);
      const input = el().querySelector('.shop__search-input') as HTMLInputElement;
      input.value = 'belt';
      input.dispatchEvent(new Event('input'));
      tick(300);
      listRequest().flush(collection([apiProduct(5)], 2));

      observer().intersect();

      const req = listRequest();
      expect(req.request.params.get('search')).toBe('belt');
      expect(req.request.params.get('page')).toBe('2');
      req.flush(collection([apiProduct(6)], 2));
      expect(component.products().map(p => p.id)).toEqual([5, 6]);
    }));

    it('cancels a pending next page when a new search starts', fakeAsync(() => {
      setup();
      init([apiProduct(1)], 3);
      observer().intersect();
      const nextPage = listRequest();

      const input = el().querySelector('.shop__search-input') as HTMLInputElement;
      input.value = 'belt';
      input.dispatchEvent(new Event('input'));
      tick(300);

      expect(nextPage.cancelled).toBeTrue();
      expect(component.isLoadingMore()).toBeFalse();
      listRequest().flush(collection([apiProduct(5)], 1));
      expect(component.products().map(p => p.id)).toEqual([5]);
    }));

    it('keeps the loaded products and allows another attempt when the next page fails', () => {
      setup();
      init([apiProduct(1)], 3);

      observer().intersect();
      listRequest().flush('fail', { status: 500, statusText: 'Server Error' });

      expect(component.isLoadingMore()).toBeFalse();
      expect(component.products().map(p => p.id)).toEqual([1]);
      expect(component.currentPage()).toBe(1);

      observer().intersect();
      const retry = listRequest();
      expect(retry.request.params.get('page')).toBe('2');
      retry.flush(collection([apiProduct(2)], 3));
    });

    it('stops observing when the page is left', () => {
      setup();
      init([apiProduct(1)]);
      const active = observer();

      fixture.destroy();

      expect(active.disconnected).toBeTrue();
    });
  });

  describe('product group filter', () => {
    function openFilter(): void {
      (el().querySelector('.shop__filter-btn') as HTMLButtonElement).click();
      fixture.detectChanges();
    }
    const filterLabel = (): string => trimmed(el().querySelector('.shop__filter-btn'));

    it('offers the product groups returned by the API', () => {
      setup();
      init([apiProduct(1)]);
      expect(el().querySelector('.shop__filter-menu')).toBeNull();

      openFilter();

      expect(Array.from(el().querySelectorAll('.shop__filter-label')).map(trimmed)).toEqual(['Bearings', 'Belts']);
      expect(filterLabel()).toBe('Filter by product group');
    });

    it('asks the API for the checked groups and starts again at page one', () => {
      setup();
      init([apiProduct(1, { productGroupId: 3 }), apiProduct(2, { productGroupId: 4 }), apiProduct(3)], 40);
      openFilter();

      (el().querySelectorAll('.shop__filter-checkbox')[0] as HTMLInputElement).dispatchEvent(new Event('change'));
      const bearings = listRequest();
      expect(bearings.request.params.getAll('productGroupId[]')).toEqual(['3']);
      expect(bearings.request.params.get('page')).toBe('1');
      bearings.flush(collection([apiProduct(1, { productGroupId: 3 })], 12));
      fixture.detectChanges();

      expect(cardCodes()).toEqual(['PN-1']);
      expect(trimmed(el().querySelector('.shop__count'))).toBe('12');
      expect(filterLabel()).toBe('1 filter selected');
      expect(Array.from(el().querySelectorAll('.shop__filter-pill')).map(trimmed)).toEqual(['Bearings']);

      (el().querySelectorAll('.shop__filter-checkbox')[1] as HTMLInputElement).dispatchEvent(new Event('change'));
      const both = listRequest();
      expect(both.request.params.getAll('productGroupId[]')).toEqual(['3', '4']);
      both.flush(collection([apiProduct(1, { productGroupId: 3 }), apiProduct(2, { productGroupId: 4 })], 20));
      fixture.detectChanges();

      expect(cardCodes()).toEqual(['PN-1', 'PN-2']);
      expect(filterLabel()).toBe('2 filters selected');
    });

    it('keeps the checked groups for the following pages', () => {
      setup();
      init([apiProduct(1)], 40);
      component.toggleGroup('4');
      listRequest().flush(collection([apiProduct(2, { productGroupId: 4 })], 3));
      fixture.detectChanges();

      observer().intersect();
      const next = listRequest();
      expect(next.request.params.get('page')).toBe('2');
      expect(next.request.params.getAll('productGroupId[]')).toEqual(['4']);
      next.flush(collection([apiProduct(5, { productGroupId: 4 })], 3));
    });

    it('shows the empty state when the checked group has no products', () => {
      setup();
      init([apiProduct(1, { productGroupId: 3 })]);

      component.toggleGroup('4');
      listRequest().flush(collection([]));
      fixture.detectChanges();

      expect(cards().length).toBe(0);
      expect(trimmed(el().querySelector('.shop__count'))).toBe('0');
      expect(trimmed(el().querySelector('.ui-empty-state__title'))).toBe('No products found');
    });

    it('asks for the whole list again when a filter pill is removed or the group is unchecked', () => {
      setup();
      init([apiProduct(1, { productGroupId: 3 }), apiProduct(2, { productGroupId: 4 })]);
      component.toggleGroup('3');
      listRequest().flush(collection([apiProduct(1, { productGroupId: 3 })]));
      component.toggleGroup('4');
      listRequest().flush(collection([apiProduct(1, { productGroupId: 3 }), apiProduct(2, { productGroupId: 4 })]));
      fixture.detectChanges();

      (el().querySelector('.shop__filter-pill-remove') as HTMLButtonElement).click();
      const onlyBelts = listRequest();
      expect(onlyBelts.request.params.getAll('productGroupId[]')).toEqual(['4']);
      onlyBelts.flush(collection([apiProduct(2, { productGroupId: 4 })]));
      fixture.detectChanges();
      expect(cardCodes()).toEqual(['PN-2']);

      component.toggleGroup('4');
      const all = listRequest();
      expect(all.request.params.has('productGroupId[]')).toBeFalse();
      all.flush(collection([apiProduct(1, { productGroupId: 3 }), apiProduct(2, { productGroupId: 4 })]));
      fixture.detectChanges();
      expect(cardCodes()).toEqual(['PN-1', 'PN-2']);
      expect(el().querySelector('.shop__active-filters')).toBeNull();
    });
  });

  describe('sorting', () => {
    const sortSelect = (): HTMLSelectElement => el().querySelector('.shop__sort-select') as HTMLSelectElement;
    function choose(value: string): void {
      sortSelect().value = value;
      sortSelect().dispatchEvent(new Event('change'));
    }
    const orderOf = (req: TestRequest): string[] =>
      req.request.params.keys().filter(key => key.startsWith('order[')).map(key => `${key}=${req.request.params.get(key)}`);

    it('offers the old shop\'s sort options with "Latest first" chosen', () => {
      setup();
      init([apiProduct(1)]);

      expect(Array.from(sortSelect().options).map(option => trimmed(option))).toEqual(
        ['Latest first', 'Oldest first', 'Price low to high', 'Price high to low']
      );
      expect(sortSelect().value).toBe('latest');
    });

    it('reloads page one in the chosen order, keeping the search and the groups', fakeAsync(() => {
      setup();
      init([apiProduct(1)], 40);
      component.onSearchChange('bearing');
      tick(300);
      listRequest().flush(collection([apiProduct(1)], 40));
      component.toggleGroup('3');
      listRequest().flush(collection([apiProduct(1)], 40));
      fixture.detectChanges();

      choose('price-asc');
      const cheapest = listRequest();
      expect(orderOf(cheapest)).toEqual(['order[price]=asc', 'order[id]=asc']);
      expect(cheapest.request.params.get('page')).toBe('1');
      expect(cheapest.request.params.get('search')).toBe('bearing');
      expect(cheapest.request.params.getAll('productGroupId[]')).toEqual(['3']);
      cheapest.flush(collection([apiProduct(1)], 40));

      choose('price-desc');
      const dearest = listRequest();
      expect(orderOf(dearest)).toEqual(['order[price]=desc', 'order[id]=desc']);
      dearest.flush(collection([apiProduct(1)], 40));

      choose('oldest');
      const oldest = listRequest();
      expect(orderOf(oldest)).toEqual(['order[inStock]=desc', 'order[createdAt]=asc', 'order[id]=asc']);
      oldest.flush(collection([apiProduct(1)], 40));
      fixture.detectChanges();

      // "Latest first" is the API's default order (and keeps the best search matches on top).
      choose('latest');
      const latest = listRequest();
      expect(orderOf(latest)).toEqual([]);
      latest.flush(collection([apiProduct(1)], 40));
    }));

    it('keeps the order for the following pages and ignores choosing the same option again', () => {
      setup();
      init([apiProduct(1)], 40);
      choose('oldest');
      listRequest().flush(collection([apiProduct(1)], 40));
      fixture.detectChanges();

      choose('oldest');
      httpMock.expectNone(r => r.url === PRODUCTS_URL);

      observer().intersect();
      const next = listRequest();
      expect(next.request.params.get('page')).toBe('2');
      expect(orderOf(next)).toEqual(['order[inStock]=desc', 'order[createdAt]=asc', 'order[id]=asc']);
      next.flush(collection([apiProduct(2)], 40));
    });
  });

  describe('price per pack', () => {
    const packLines = (root: Element | null | undefined): string[] =>
      Array.from(root?.querySelectorAll('.pack-price__line') ?? []).map(trimmed);

    it('shows the pack price on the card and in the panel of a part sold in steps', () => {
      setup();
      init([apiProduct(1, { qtyStep: 100, price: 0.64 }), apiProduct(2)]);

      expect(packLines(cardFor(1))).toEqual(['Price for pack of 100: € 64,00']);
      expect(trimmed(cardFor(1).querySelector('.product-card__price'))).toBe('€ 0,64');
      expect(packLines(cardFor(2))).toEqual([]);

      openPanel(1, apiProduct(1, { qtyStep: 100, price: 0.8, hasDiscount: true, hasCustomerPrice: true, discountSource: 'customer_price', campaignDiscountPercent: 20, discountedPrice: 0.64 }));

      expect(packLines(panel())).toEqual(['Your price for pack of 100: € 64,00', 'Regular price for pack of 100: € 80,00']);
    });
  });

  describe('wishlist', () => {
    it('adds a product to the wishlist from its card and removes it again', () => {
      setup();
      init([apiProduct(1, { price: 120 }), apiProduct(2)]);
      const favorite = () => fixture.debugElement.queryAll(By.css('article.product-card ui-favorite-button'))[0];

      favorite().triggerEventHandler('toggleFavorite', true);
      fixture.detectChanges();

      expect(wishlist.wishlistItems()).toEqual([jasmine.objectContaining({
        productId: 1,
        productCode: 'PN-1',
        productName: 'Product 1',
        imageUrl: PLACEHOLDER,
        price: 120,
        quantity: 1,
        isFavorite: true
      })]);
      expect(component.products().map(p => p.isFavorite)).toEqual([true, false]);
      expect(cards()[0].querySelector('.ui-favorite-button--active')).not.toBeNull();
      expect(panel()).toBeNull();

      favorite().triggerEventHandler('toggleFavorite', false);
      fixture.detectChanges();

      expect(wishlist.wishlistItems()).toEqual([]);
      expect(component.products()[0].isFavorite).toBeFalse();
    });

    it('adds the open product to the wishlist from the detail panel and marks its card', () => {
      setup();
      init([apiProduct(1, { price: 120 })]);
      openPanel(1, apiProduct(1, { price: 120 }));

      (el().querySelector('.product-detail__wishlist-btn') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(wishlist.wishlistItems().map(i => i.productCode)).toEqual(['PN-1']);
      expect(component.products()[0].isFavorite).toBeTrue();
    });
  });

  describe('opening a product', () => {
    it('opens the detail panel in list view on a wide screen and loads the full product and its links', () => {
      setup();
      init([apiProduct(1, { price: 120 }), apiProduct(2)]);

      cardFor(1).click();
      fixture.detectChanges();

      expect(navigate).not.toHaveBeenCalled();
      expect(trimmed(panel()?.querySelector('.product-detail__code-value'))).toBe('PN-1');
      expect(cardFor(1).classList).toContain('product-card--selected');

      const links = linksRequest(1);
      expect(links.request.params.get('itemsPerPage')).toBe('100');
      expect(links.request.params.get('order[ord]')).toBe('asc');
      links.flush(collection([]));
      const detail = httpMock.expectOne(productUrl(1));
      expect(detail.request.method).toBe('GET');
      detail.flush(apiProduct(1, {
        price: 120,
        technicalDescription: 'Steel, 20 mm',
        imageGallery: [
          { '@id': '', '@type': '', id: 31, filename: 'a.png', mimeType: 'image/png', filePath: '/uploads/a.png', createdAt: '', updatedAt: '' },
          { '@id': '', '@type': '', id: 32, filename: 'b.png', mimeType: 'image/png', filePath: '/uploads/b.png', createdAt: '', updatedAt: '' }
        ],
        documents: [
          { id: 41, filename: 'sheet.pdf', mimeType: 'application/pdf', filePath: '/uploads/sheet.pdf' },
          { id: 42, filename: 'prices.xlsx', mimeType: 'application/vnd.ms-excel', filePath: '/uploads/prices.xlsx' }
        ] as unknown as string[]
      }));
      fixture.detectChanges();

      expect(trimmed(panel()?.querySelector('.product-detail__description-value'))).toBe('Steel, 20 mm');
      expect(component.selectedProductImages()).toEqual([
        { id: 31, imageUrl: `${environment.apiBaseUrl}/uploads/a.png`, alt: 'Product 1 - 1' },
        { id: 32, imageUrl: `${environment.apiBaseUrl}/uploads/b.png`, alt: 'Product 1 - 2' }
      ]);
      const documents = Array.from(el().querySelectorAll('.product-detail__document')) as HTMLAnchorElement[];
      expect(documents.map(a => [trimmed(a), a.getAttribute('href')])).toEqual([
        ['sheet.pdf', `${environment.apiBaseUrl}/uploads/sheet.pdf`],
        ['prices.xlsx', `${environment.apiBaseUrl}/uploads/prices.xlsx`]
      ]);
      expect(trimmed(panel()?.querySelector('.product-detail__price-value'))).toBe('€ 120,00');
    });

    it('uses the featured image as the only slide while the product has no gallery', () => {
      setup();
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));

      expect(component.selectedProductImages()).toEqual([{ id: 1, imageUrl: PLACEHOLDER, alt: 'Product 1' }]);
      expect(el().querySelector('.product-detail__documents')).toBeNull();
      expect(el().querySelector('.product-detail__linked')).toBeNull();
    });

    it('keeps the list data in the panel when the detail request fails', () => {
      setup();
      init([apiProduct(1, { price: 120 })]);

      cardFor(1).click();
      linksRequest(1).flush(collection([]));
      httpMock.expectOne(productUrl(1)).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(trimmed(panel()?.querySelector('.product-detail__code-value'))).toBe('PN-1');
      expect(trimmed(panel()?.querySelector('.product-detail__price-value'))).toBe('€ 120,00');
    });

    it('ignores the detail response of a product that is no longer the open one', () => {
      setup();
      init([apiProduct(1), apiProduct(2)]);

      cardFor(1).click();
      const firstLinks = linksRequest(1);
      const firstDetail = httpMock.expectOne(productUrl(1));
      cardFor(2).click();
      expect(firstLinks.cancelled).toBeTrue();
      linksRequest(2).flush(collection([]));
      httpMock.expectOne(productUrl(2)).flush(apiProduct(2, { technicalDescription: 'Second' }));
      firstDetail.flush(apiProduct(1, { technicalDescription: 'First' }));
      fixture.detectChanges();

      expect(component.selectedProduct()?.id).toBe(2);
      expect(trimmed(panel()?.querySelector('.product-detail__description-value'))).toBe('Second');
    });

    it('navigates to the product page instead of opening the panel in grid view', () => {
      setup();
      init([apiProduct(1)]);
      (el().querySelectorAll('.shop__view-btn')[0] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el().querySelector('.shop__products--grid')).not.toBeNull();

      cardFor(1).click();

      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products', 1]);
      expect(component.selectedProduct()).toBeNull();
    });

    it('navigates to the product page on a narrow screen', () => {
      setup({ width: 1024 });
      init([apiProduct(1)]);

      cardFor(1).click();
      (cardFor(1).querySelector('.product-card__arrow') as HTMLButtonElement).click();

      expect(navigate.calls.allArgs()).toEqual([
        [['/customer/shop/products', 1]],
        [['/customer/shop/products', 1]]
      ]);
      expect(component.selectedProduct()).toBeNull();
    });

    it('opens the panel from the arrow button on a wide screen', () => {
      setup();
      init([apiProduct(1)]);

      (cardFor(1).querySelector('.product-card__arrow') as HTMLButtonElement).click();
      linksRequest(1).flush(collection([]));
      httpMock.expectOne(productUrl(1)).flush(apiProduct(1));

      expect(component.selectedProduct()?.id).toBe(1);
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('adding to the cart', () => {
    it('adds the open product with the chosen quantity and confirms with a toast', () => {
      setup();
      init([apiProduct(1, { price: 120 })]);
      openPanel(1, apiProduct(1, { price: 120 }));

      (panel()?.querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      addButton().click();
      fixture.detectChanges();

      expect(cart.cartItems().map(i => ({ id: i.product.id, code: i.product.code, quantity: i.quantity }))).toEqual([
        { id: 1, code: 'PN-1', quantity: 2 }
      ]);
      expect(trimmed(el().querySelector('ui-toast .ui-toast__message'))).toBe('Product added to cart.');
    });

    it('starts at one order step and changes the quantity in steps', () => {
      setup();
      init([apiProduct(1, { qtyStep: 5 })]);
      openPanel(1, apiProduct(1, { qtyStep: 5 }));

      expect(component.quantity()).toBe(5);
      (panel()?.querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      addButton().click();

      expect(cart.cartItems()[0].quantity).toBe(10);
    });

    it('resets the quantity when another product is opened', () => {
      setup();
      init([apiProduct(1), apiProduct(2, { qtyStep: 4 })]);
      openPanel(1, apiProduct(1));
      (panel()?.querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      expect(component.quantity()).toBe(2);

      openPanel(2, apiProduct(2, { qtyStep: 4 }));

      expect(component.quantity()).toBe(4);
    });

    it('opens the cart from the toast action and hides the toast', () => {
      setup();
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));
      addButton().click();
      fixture.detectChanges();

      (el().querySelector('.ui-toast__action-btn') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(cart.isCartOpen()).toBeTrue();
      expect(el().querySelector('ui-toast')).toBeNull();
    });

    it('hides the toast by itself after five seconds', fakeAsync(() => {
      setup();
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));
      addButton().click();
      fixture.detectChanges();
      expect(el().querySelector('ui-toast')).not.toBeNull();

      tick(5000);
      fixture.detectChanges();

      expect(el().querySelector('ui-toast')).toBeNull();
    }));

    it('adds nothing and shows no toast for an agent who has not selected a customer', () => {
      setup({ isAgent: true });
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));

      addButton().click();
      fixture.detectChanges();

      expect(cart.cartItems()).toEqual([]);
      expect(el().querySelector('ui-toast')).toBeNull();
      expect(notification.warning).toHaveBeenCalledWith('Please select a customer before adding products to cart.');
    });

    it('stamps the selected customer on the line of an agent', () => {
      setup({ isAgent: true, selected: managedClient(7) });
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));

      addButton().click();

      expect(cart.cartItems()[0]).toEqual(jasmine.objectContaining({ clientId: 7, clientName: 'Client 7', clientCode: 'C7', quantity: 1 }));
    });
  });

  describe('products that are currently not available', () => {
    it('marks the card and the detail panel and disables "Add to Cart"', () => {
      setup();
      init([apiProduct(1, { inStock: false }), apiProduct(2)]);

      expect(trimmed(cardFor(1).querySelector('.product-card__stock-badge'))).toBe('Currently not available');
      expect(cardFor(2).querySelector('.product-card__stock-badge')).toBeNull();

      openPanel(1, apiProduct(1, { inStock: false }));

      expect(trimmed(panel()?.querySelector('.product-detail__stock-badge'))).toBe('Currently not available');
      expect(addButton().disabled).toBeTrue();
      expect(addButton().getAttribute('title')).toBe('Currently not available');
    });

    it('refuses to add the product even when the action is triggered directly', () => {
      setup();
      init([apiProduct(1, { inStock: false })]);
      openPanel(1, apiProduct(1, { inStock: false }));

      component.addToCart();
      fixture.detectChanges();

      expect(cart.cartItems()).toEqual([]);
      expect(el().querySelector('ui-toast')).toBeNull();
      expect(notification.warning).toHaveBeenCalledWith('PN-1 is currently not available.');
    });

    it('disables the button when the detail response reports the product as unavailable', () => {
      setup();
      init([apiProduct(1)]);

      openPanel(1, apiProduct(1, { inStock: false }));

      expect(addButton().disabled).toBeTrue();
    });

    it('keeps "Add to Cart" enabled for an available product', () => {
      setup();
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));

      expect(addButton().disabled).toBeFalse();
      expect(addButton().hasAttribute('title')).toBeFalse();
      expect(panel()?.querySelector('.product-detail__stock-badge')).toBeNull();
    });
  });

  describe('connected parts in the detail panel', () => {
    const LINKS = [
      { id: 1, parentProductId: 1, childProductId: 20, relationType: 'alternative', ord: 2 },
      { id: 2, parentProductId: 1, childProductId: 21, relationType: 'replacement', ord: 1 },
      { id: 3, parentProductId: 1, childProductId: 22, relationType: 'alternative', ord: 1 }
    ];

    function openWithLinks(children: Product[]): void {
      cardFor(1).click();
      linksRequest(1).flush(collection(LINKS));
      httpMock.expectOne(productUrl(1)).flush(apiProduct(1));
      const batch = httpMock.expectOne(r => r.url === PRODUCTS_URL && r.params.has('id[]'));
      expect(batch.request.params.getAll('id[]')).toEqual(['21', '22', '20']);
      expect(batch.request.params.get('itemsPerPage')).toBe('100');
      batch.flush(collection(children));
      fixture.detectChanges();
    }

    it('lists alternative and replacement parts in link order with their prices', () => {
      setup();
      init([apiProduct(1)]);

      openWithLinks([
        apiProduct(20, { price: 30 }),
        apiProduct(21, { price: 50, discountedPrice: 45, campaignDiscountPercent: 10 }),
        apiProduct(22, { price: 7 })
      ]);

      const sections = Array.from(el().querySelectorAll('.product-detail__linked-section'));
      expect(sections.map(s => trimmed(s.querySelector('.product-detail__linked-label')))).toEqual(['Alternative parts', 'Replacement parts']);
      expect(Array.from(sections[0].querySelectorAll('.product-detail__linked-code')).map(trimmed)).toEqual(['PN-22', 'PN-20']);
      expect(Array.from(sections[0].querySelectorAll('.product-detail__linked-price')).map(trimmed)).toEqual(['€ 7,00', '€ 30,00']);
      expect(Array.from(sections[1].querySelectorAll('.product-detail__linked-price')).map(trimmed)).toEqual(['€ 45,00']);
      expect(sections[1].querySelector('.product-detail__linked-name')?.getAttribute('href')).toBe('/customer/shop/products/21');
    });

    it('adds one order step of a connected part without opening it', () => {
      setup();
      init([apiProduct(1)]);
      openWithLinks([apiProduct(20), apiProduct(21, { qtyStep: 6 }), apiProduct(22)]);

      const replacement = el().querySelectorAll('.product-detail__linked-section')[1];
      (replacement.querySelector('.product-detail__linked-add') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(cart.cartItems().map(i => ({ code: i.product.code, quantity: i.quantity }))).toEqual([{ code: 'PN-21', quantity: 6 }]);
      expect(component.selectedProduct()?.id).toBe(1);
      expect(el().querySelector('ui-toast')).not.toBeNull();
    });

    it('disables "Add" for a connected part that is currently not available', () => {
      setup();
      init([apiProduct(1)]);
      openWithLinks([apiProduct(20), apiProduct(21, { inStock: false }), apiProduct(22)]);

      const buttons = Array.from(el().querySelectorAll('.product-detail__linked-add')) as HTMLButtonElement[];
      expect(buttons.map(b => b.disabled)).toEqual([false, false, true]);
      expect(buttons[2].getAttribute('title')).toBe('Currently not available');
      expect(buttons[0].getAttribute('title')).toBe('Add to cart');
      expect(trimmed(el().querySelectorAll('.product-detail__linked-section')[1].querySelector('.product-detail__stock-badge'))).toBe('Currently not available');

      component.addLinkedToCart(component.linkedProducts().replacement[0], new Event('click'));
      expect(cart.cartItems()).toEqual([]);
    });

    it('hides the block when the links cannot be loaded', () => {
      setup();
      init([apiProduct(1)]);

      cardFor(1).click();
      linksRequest(1).flush('fail', { status: 500, statusText: 'Server Error' });
      httpMock.expectOne(productUrl(1)).flush(apiProduct(1));
      fixture.detectChanges();

      expect(el().querySelector('.product-detail__linked')).toBeNull();
      expect(panel()).not.toBeNull();
    });
  });

  describe('client agent', () => {
    it('shows the "Ordering for" bar and whose prices are shown', () => {
      setup({ isAgent: true, selected: managedClient(7) });
      init([apiProduct(1)]);

      expect(trimmed(el().querySelector('.shop__agent-label'))).toBe('Ordering for:');
      expect(el().querySelector('app-agent-client-select')).not.toBeNull();
      expect(trimmed(el().querySelector('.shop__agent-note'))).toBe('Prices shown for Client 7');
    });

    it('shows no price note while no customer is selected', () => {
      setup({ isAgent: true });
      init([apiProduct(1)]);

      expect(el().querySelector('.shop__agent-bar')).not.toBeNull();
      expect(el().querySelector('.shop__agent-note')).toBeNull();
    });

    it('hides the agent bar from a regular customer', () => {
      setup();
      init([apiProduct(1)]);

      expect(el().querySelector('.shop__agent-bar')).toBeNull();
      expect(el().querySelector('.shop__cart-badges')).toBeNull();
    });

    it('reloads the first page with the new prices when the agent switches customer', () => {
      setup({ isAgent: true, selected: managedClient(7) });
      init([apiProduct(1, { price: 100 })], 40);

      selectedClient$.next(managedClient(9));
      clientChanges$.next(managedClient(9));

      const req = listRequest();
      expect(req.request.params.get('page')).toBe('1');
      req.flush(collection([apiProduct(1, { price: 80 })], 40));
      fixture.detectChanges();

      expect(trimmed(cardFor(1).querySelector('.product-card__price'))).toBe('€ 80,00');
      expect(trimmed(el().querySelector('.shop__agent-note'))).toBe('Prices shown for Client 9');
      httpMock.expectNone(productUrl(1));
    });

    it('re-prices the open detail panel and its connected parts on a customer switch', () => {
      setup({ isAgent: true, selected: managedClient(7) });
      init([apiProduct(1, { price: 100 })]);
      openPanel(1, apiProduct(1, { price: 100 }));

      selectedClient$.next(managedClient(9));
      clientChanges$.next(managedClient(9));

      listRequest().flush(collection([apiProduct(1, { price: 80 })]));
      linksRequest(1).flush(collection([]));
      httpMock.expectOne(productUrl(1)).flush(apiProduct(1, { price: 80 }));
      fixture.detectChanges();

      expect(trimmed(panel()?.querySelector('.product-detail__price-value'))).toBe('€ 80,00');
    });

    it('summarises the cart per customer next to the view switch', () => {
      localStorage.setItem('cart_items', JSON.stringify([
        { id: 'cart-1-7', product: { id: 1, code: 'PN-1', name: 'Product 1', price: 10, image: '', isFavorite: false, group: '', inStock: true }, quantity: 2, isFavorite: false, discountPercent: 0, clientId: 7, clientName: 'Client 7', clientCode: 'C7' },
        { id: 'cart-2-7', product: { id: 2, code: 'PN-2', name: 'Product 2', price: 10, image: '', isFavorite: false, group: '', inStock: true }, quantity: 1, isFavorite: false, discountPercent: 0, clientId: 7, clientName: 'Client 7', clientCode: 'C7' },
        { id: 'cart-1-9', product: { id: 1, code: 'PN-1', name: 'Product 1', price: 10, image: '', isFavorite: false, group: '', inStock: true }, quantity: 4, isFavorite: false, discountPercent: 0, clientId: 9, clientName: 'Client 9', clientCode: 'C9' },
        { id: 'cart-3-self', product: { id: 3, code: 'PN-3', name: 'Product 3', price: 10, image: '', isFavorite: false, group: '', inStock: true }, quantity: 1, isFavorite: false, discountPercent: 0 }
      ]));
      setup({ isAgent: true, selected: managedClient(7) });
      init([apiProduct(1)]);

      const badges = Array.from(el().querySelectorAll('.shop__cart-badge'));
      expect(badges.map(b => [trimmed(b.querySelector('.shop__cart-badge-name')), trimmed(b.querySelector('.shop__cart-badge-count'))])).toEqual([
        ['Client 7', '2'],
        ['Client 9', '1']
      ]);
      expect(Array.from(badges[0].querySelectorAll('.shop__cart-badge-popover-item')).map(trimmed)).toEqual([
        'PN-1Product 1×2',
        'PN-2Product 2×1'
      ]);
      expect(trimmed(badges[1].querySelector('.shop__cart-badge-popover-count'))).toBe('1 item(s)');
    });
  });

  describe('view mode', () => {
    it('starts in list view and switches to grid view, which hides the detail panel', () => {
      setup();
      init([apiProduct(1)]);
      openPanel(1, apiProduct(1));
      expect(el().querySelector('.shop__products--list')).not.toBeNull();
      expect(panel()).not.toBeNull();

      (el().querySelectorAll('.shop__view-btn')[0] as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(el().querySelector('.shop__products--grid')).not.toBeNull();
      expect(panel()).toBeNull();
    });
  });
});
