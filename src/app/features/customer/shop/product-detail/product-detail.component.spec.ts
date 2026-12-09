import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, ParamMap, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, EMPTY, Subject, of } from 'rxjs';
import { environment } from '@env/environment';
import { ProductDetailComponent } from './product-detail.component';
import { AuthService } from '@core/auth/auth.service';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { LoggerService } from '@core/services/logger.service';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { USER_ROLES } from '@core/models/auth.model';
import { Product } from '@core/models';

const API = `${environment.apiBaseUrl}${environment.apiPath}`;
const PRODUCTS_URL = `${API}/products`;
const LINKS_URL = `${API}/product_product_links`;
const productUrl = (id: number | string) => `${PRODUCTS_URL}/${id}`;

const PLACEHOLDER = '/images/product-placeholder.svg';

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

function link(childProductId: number, relationType: 'alternative' | 'replacement', ord: number): object {
  return { id: childProductId, parentProductId: 5, childProductId, relationType, ord };
}

function collection<T>(member: T[]): { member: T[]; totalItems: number } {
  return { member, totalItems: member.length };
}

describe('ProductDetailComponent', () => {
  let fixture: ComponentFixture<ProductDetailComponent>;
  let component: ProductDetailComponent;
  let httpMock: HttpTestingController;
  let cart: CartService;
  let wishlist: WishlistService;
  let notification: jasmine.SpyObj<NotificationService>;
  let navigate: jasmine.Spy;
  let paramMap$: BehaviorSubject<ParamMap>;
  let clientChanges$: Subject<ManagedClientResponse | null>;

  function setup(options: { id?: string | null; isAgent?: boolean; selected?: ManagedClientResponse | null } = {}): void {
    const id = options.id === undefined ? '5' : options.id;
    const isAgent = options.isAgent ?? false;
    paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap(id ? { id } : {}));
    clientChanges$ = new Subject<ManagedClientResponse | null>();

    const auth = {
      hasRole: (role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT,
      getCurrentUser: () => null,
      sessionEnded$: EMPTY,
      currentUser$: of(null)
    };
    const selection = {
      getSelectedClient: () => options.selected ?? null,
      selectedClient$: of(options.selected ?? null),
      selectedClientChanges$: clientChanges$.asObservable()
    };
    const route = {
      paramMap: paramMap$.asObservable(),
      get snapshot() { return { paramMap: paramMap$.value }; }
    };
    const quietLogger = jasmine.createSpyObj('ScopedLogger', ['debug', 'info', 'warn', 'error']);
    const logger = jasmine.createSpyObj('LoggerService', ['debug', 'info', 'warn', 'error', 'createLogger']);
    logger.createLogger.and.returnValue(quietLogger);
    notification = jasmine.createSpyObj('NotificationService', ['success', 'error', 'info', 'warning']);

    TestBed.configureTestingModule({
      imports: [ProductDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        { provide: ActivatedRoute, useValue: route },
        { provide: AuthService, useValue: auth },
        { provide: AgentClientSelectionService, useValue: selection },
        { provide: NotificationService, useValue: notification },
        { provide: LoggerService, useValue: logger }
      ]
    });

    httpMock = TestBed.inject(HttpTestingController);
    cart = TestBed.inject(CartService);
    wishlist = TestBed.inject(WishlistService);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(ProductDetailComponent);
    component = fixture.componentInstance;
  }

  const linksRequest = (parentId: number): TestRequest =>
    httpMock.expectOne(r => r.url === LINKS_URL && r.params.get('parentProductId') === String(parentId));
  const batchRequest = (): TestRequest => httpMock.expectOne(r => r.url === PRODUCTS_URL && r.params.has('id[]'));

  /** Answers the product request and an empty links request of the current load. */
  function errorTitle(): string | null {
    return el().querySelector('ui-error-state .ui-empty-state__title')?.textContent?.trim() ?? null;
  }

  function flushProduct(product: Product): void {
    httpMock.expectOne(productUrl(product.id)).flush(product);
    linksRequest(product.id).flush(collection([]));
    fixture.detectChanges();
  }

  function init(product: Product): void {
    fixture.detectChanges();
    flushProduct(product);
  }

  /** Product 5 with alternatives 22, 20 and replacement 21 (in link order). */
  function initWithLinks(children: Product[]): void {
    fixture.detectChanges();
    httpMock.expectOne(productUrl(5)).flush(apiProduct(5));
    linksRequest(5).flush(collection([link(20, 'alternative', 2), link(21, 'replacement', 1), link(22, 'alternative', 1)]));
    batchRequest().flush(collection(children));
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
  const trimmed = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const addButton = (): HTMLButtonElement => el().querySelector('.product-card__add-btn') as HTMLButtonElement;
  const sections = (): Element[] => Array.from(el().querySelectorAll('.related-products'));

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    fixture?.destroy();
    httpMock.verify();
    localStorage.clear();
  });

  describe('loading by route id', () => {
    it('requests the product of the route and its links', () => {
      setup();
      fixture.detectChanges();

      const product = httpMock.expectOne(productUrl(5));
      const links = linksRequest(5);
      expect(product.request.method).toBe('GET');
      expect(product.request.headers.get('Accept')).toBe('application/ld+json');
      expect(links.request.params.get('itemsPerPage')).toBe('100');
      expect(links.request.params.get('order[ord]')).toBe('asc');
      expect(component.isLoading()).toBeTrue();
      expect(el().querySelector('.page-content')).toBeNull();

      product.flush(apiProduct(5));
      links.flush(collection([]));
      expect(component.isLoading()).toBeFalse();
    });

    it('renders code, name, descriptions and the price', () => {
      setup();
      init(apiProduct(5, {
        name: 'Ball bearing',
        partNo: 'BB-100',
        price: 1234.5,
        shortDescription: '<b>Sealed</b> bearing',
        technicalDescription: 'Steel, 20 mm'
      }));

      expect(trimmed(el().querySelector('.product-card__code-value'))).toBe('BB-100');
      expect(trimmed(el().querySelector('.product-card__name'))).toBe('Ball bearing');
      expect(el().querySelector('.product-card__short-desc')?.innerHTML).toBe('<b>Sealed</b> bearing');
      expect(trimmed(el().querySelector('.product-card__tech-value'))).toBe('Steel, 20 mm');
      expect(trimmed(el().querySelector('.product-card__price-label'))).toBe('€ 1.234,50');
      expect(el().querySelector('.product-card__discount-badge')).toBeNull();
      expect(component.breadcrumbItems()).toEqual([{ label: 'Shop', route: '/customer/shop' }, { label: 'Ball bearing' }]);
    });

    it('shows list price, discount badge and discounted price for a discounted product', () => {
      setup();
      init(apiProduct(5, { price: 120, hasDiscount: true, campaignDiscountPercent: 10, discountedPrice: 108 }));

      expect(trimmed(el().querySelector('.product-card__price-label--original'))).toBe('€ 120,00');
      expect(trimmed(el().querySelector('.product-card__discount-badge'))).toBe('-10%');
      expect(trimmed(el().querySelector('.product-card__price-label--discounted'))).toBe('€ 108,00');
    });

    it('shows the price per pack of a part sold in steps', () => {
      setup();
      init(apiProduct(5, { price: 0.8, qtyStep: 100, hasDiscount: true, campaignDiscountPercent: 20, discountedPrice: 0.64 }));

      expect(Array.from(el().querySelectorAll('.pack-price__line')).map(trimmed)).toEqual([
        'Your price for pack of 100: € 64,00',
        'Regular price for pack of 100: € 80,00'
      ]);
      expect(trimmed(el().querySelector('.product-card__price-label--discounted'))).toBe('€ 0,64');
    });

    it('shows no pack price for a part sold singly', () => {
      setup();
      init(apiProduct(5, { price: 12 }));

      expect(el().querySelectorAll('.pack-price__line').length).toBe(0);
    });

    it('builds the gallery from the product images', () => {
      setup();
      init(apiProduct(5, {
        imageGallery: [
          { '@id': '', '@type': '', id: 31, filename: 'a.png', mimeType: 'image/png', filePath: '/uploads/a.png', createdAt: '', updatedAt: '' },
          { '@id': '', '@type': '', id: 32, filename: 'b.png', mimeType: 'image/png', filePath: '/uploads/b.png', createdAt: '', updatedAt: '' }
        ]
      }));

      expect(component.productImages()).toEqual([
        { id: 31, imageUrl: `${environment.apiBaseUrl}/uploads/a.png`, alt: 'Product 5 - 1' },
        { id: 32, imageUrl: `${environment.apiBaseUrl}/uploads/b.png`, alt: 'Product 5 - 2' }
      ]);
      expect(el().querySelectorAll('ui-carousel .ui-carousel__slide').length).toBe(2);
    });

    it('falls back to the featured image, then to the placeholder, when there is no gallery', () => {
      setup();
      init(apiProduct(5, {
        featuredImage: { '@id': '', '@type': '', id: 9, filename: 'f.png', mimeType: 'image/png', filePath: '/uploads/f.png', createdAt: '', updatedAt: '' }
      }));
      expect(component.productImages()).toEqual([{ id: 1, imageUrl: `${environment.apiBaseUrl}/uploads/f.png`, alt: 'Product 5' }]);

      paramMap$.next(convertToParamMap({ id: '6' }));
      flushProduct(apiProduct(6));
      expect(component.productImages()).toEqual([{ id: 1, imageUrl: PLACEHOLDER, alt: 'Product 6' }]);
    });

    it('lists the documents as download links with an icon per file type', () => {
      setup();
      init(apiProduct(5, {
        documents: [
          { id: 41, filename: 'sheet.pdf', mimeType: 'application/pdf', filePath: '/uploads/sheet.pdf' },
          { id: 42, filename: 'prices.csv', mimeType: 'text/csv', filePath: '/uploads/prices.csv' },
          { id: 43, filename: 'drawing.dwg', mimeType: 'application/acad', filePath: '/uploads/drawing.dwg' }
        ] as unknown as string[]
      }));

      const links = Array.from(el().querySelectorAll('.product-card__document')) as HTMLAnchorElement[];
      expect(links.map(a => [trimmed(a), a.getAttribute('href')])).toEqual([
        ['sheet.pdf', `${environment.apiBaseUrl}/uploads/sheet.pdf`],
        ['prices.csv', `${environment.apiBaseUrl}/uploads/prices.csv`],
        ['drawing.dwg', `${environment.apiBaseUrl}/uploads/drawing.dwg`]
      ]);
      expect(links.every(a => a.hasAttribute('download') && a.getAttribute('rel') === 'noopener noreferrer')).toBeTrue();
      expect(component.getDocumentIcon('application/pdf')).toBe('file-text');
      expect(component.getDocumentIcon('text/csv')).toBe('file-spreadsheet');
      expect(component.getDocumentIcon('application/vnd.ms-excel')).toBe('file-spreadsheet');
      expect(component.getDocumentIcon('application/acad')).toBe('file');
    });

    it('shows no documents block for a product without documents', () => {
      setup();
      init(apiProduct(5));

      expect(el().querySelector('.product-card__documents')).toBeNull();
      expect(sections().length).toBe(0);
    });

    it('loads the other product when the route id changes', () => {
      setup();
      init(apiProduct(5, { qtyStep: 5 }));
      expect(component.quantity()).toBe(5);

      paramMap$.next(convertToParamMap({ id: '6' }));
      expect(component.isLoading()).toBeTrue();
      flushProduct(apiProduct(6));

      expect(trimmed(el().querySelector('.product-card__code-value'))).toBe('PN-6');
      expect(component.quantity()).toBe(1);
    });

    it('requests nothing when the route has no product id', () => {
      setup({ id: null });
      fixture.detectChanges();

      httpMock.expectNone(() => true);
      expect(el().querySelector('.page-content')).toBeNull();
    });
  });

  describe('not found and errors', () => {
    it('renders no product and stops loading when the product does not exist', () => {
      setup();
      fixture.detectChanges();
      httpMock.expectOne(productUrl(5)).flush({ detail: 'Not Found' }, { status: 404, statusText: 'Not Found' });
      const links = linksRequest(5);
      if (!links.cancelled) {
        links.flush(collection([]));
      }
      fixture.detectChanges();

      expect(component.isLoading()).toBeFalse();
      expect(component.product()).toBeNull();
      expect(el().querySelector('.page-content')).toBeNull();
      expect(component.breadcrumbItems()[1]).toEqual({ label: 'Product' });
    });

    it('renders no product when the API answers with an empty body', () => {
      setup();
      fixture.detectChanges();
      httpMock.expectOne(productUrl(5)).flush(null);
      linksRequest(5).flush(collection([]));
      fixture.detectChanges();

      expect(component.isLoading()).toBeFalse();
      expect(el().querySelector('.page-content')).toBeNull();
      expect(errorTitle()).toBe('Product not found');
      expect(el().querySelector('ui-error-state .ui-empty-state__action')).toBeNull();
    });

    it('says that the product does not exist on a 404, without a retry', () => {
      setup();
      fixture.detectChanges();
      linksRequest(5).flush(collection([]));
      httpMock.expectOne(productUrl(5)).flush({ detail: 'Not Found' }, { status: 404, statusText: 'Not Found' });
      fixture.detectChanges();

      expect(errorTitle()).toBe('Product not found');
      expect(el().querySelector('ui-error-state .ui-empty-state__action')).toBeNull();
    });

    it('says that loading failed on a server error and loads the product again on Retry', () => {
      setup();
      fixture.detectChanges();
      linksRequest(5).flush(collection([]));
      httpMock.expectOne(productUrl(5)).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(errorTitle()).toBe('Could not load the product');

      (el().querySelector('ui-error-state .ui-empty-state__action') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(errorTitle()).toBeNull();
      linksRequest(5).flush(collection([]));
      httpMock.expectOne(productUrl(5)).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(errorTitle()).toBe('Could not load the product');
    });

    it('stops loading on a server error and adds nothing to the cart', () => {
      setup();
      fixture.detectChanges();
      linksRequest(5).flush(collection([]));
      httpMock.expectOne(productUrl(5)).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      component.addToCart();
      component.addToWishlist();

      expect(component.isLoading()).toBeFalse();
      expect(cart.cartItems()).toEqual([]);
      expect(wishlist.wishlistItems()).toEqual([]);
    });

    it('still shows the product when its links cannot be loaded', () => {
      setup();
      fixture.detectChanges();
      httpMock.expectOne(productUrl(5)).flush(apiProduct(5));
      linksRequest(5).flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(trimmed(el().querySelector('.product-card__code-value'))).toBe('PN-5');
      expect(sections().length).toBe(0);
    });

    it('still shows the product when the linked products cannot be loaded', () => {
      setup();
      fixture.detectChanges();
      httpMock.expectOne(productUrl(5)).flush(apiProduct(5));
      linksRequest(5).flush(collection([link(20, 'alternative', 1)]));
      batchRequest().flush('fail', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(trimmed(el().querySelector('.product-card__code-value'))).toBe('PN-5');
      expect(sections().length).toBe(0);
    });
  });

  describe('linked parts', () => {
    it('fetches the linked products in one request and lists them per relation in link order', () => {
      setup();
      fixture.detectChanges();
      httpMock.expectOne(productUrl(5)).flush(apiProduct(5));
      linksRequest(5).flush(collection([link(20, 'alternative', 2), link(21, 'replacement', 1), link(22, 'alternative', 1)]));

      const batch = batchRequest();
      expect(batch.request.params.getAll('id[]')).toEqual(['21', '22', '20']);
      expect(batch.request.params.get('itemsPerPage')).toBe('100');
      batch.flush(collection([
        apiProduct(20, { price: 30 }),
        apiProduct(21, { price: 50, campaignDiscountPercent: 10, discountedPrice: 45 }),
        apiProduct(22, { price: 7 })
      ]));
      fixture.detectChanges();

      expect(sections().map(s => trimmed(s.querySelector('.related-products__header h2')))).toEqual(['Alternative parts', 'Replacement parts']);
      expect(Array.from(sections()[0].querySelectorAll('.related-card__code')).map(trimmed)).toEqual(['PN-22', 'PN-20']);
      expect(Array.from(sections()[0].querySelectorAll('.related-card__price')).map(trimmed)).toEqual(['€ 7,00', '€ 30,00']);
      expect(Array.from(sections()[1].querySelectorAll('.related-card__price')).map(trimmed)).toEqual(['€ 50,00', '€ 45,00']);
      expect(trimmed(sections()[1].querySelector('.related-card__discount-badge'))).toBe('-10%');
    });

    it('renders only the relation that has parts and skips links to products the API did not return', () => {
      setup();
      initWithLinks([apiProduct(21)]);

      expect(sections().map(s => trimmed(s.querySelector('.related-products__header h2')))).toEqual(['Replacement parts']);
    });

    it('marks a linked part that is currently not available', () => {
      setup();
      initWithLinks([apiProduct(20), apiProduct(21, { inStock: false }), apiProduct(22)]);

      expect(sections()[0].querySelector('.related-card__stock-badge')).toBeNull();
      expect(trimmed(sections()[1].querySelector('.related-card__stock-badge'))).toBe('Currently not available');
    });

    it('opens a linked part when its card is clicked', () => {
      setup();
      initWithLinks([apiProduct(20), apiProduct(21), apiProduct(22)]);

      (sections()[1].querySelector('.related-card') as HTMLElement).click();

      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products', 21]);
    });

    it('toggles a linked part on the wishlist without opening it', () => {
      setup();
      initWithLinks([apiProduct(20), apiProduct(21, { price: 50 }), apiProduct(22)]);
      const favorite = () => fixture.debugElement.queryAll(By.css('.related-card ui-favorite-button'))[2];

      favorite().triggerEventHandler('toggleFavorite', true);
      fixture.detectChanges();

      expect(wishlist.wishlistItems()).toEqual([jasmine.objectContaining({ productId: 21, productCode: 'PN-21', price: 50, quantity: 1 })]);
      expect(component.replacementProducts()[0].isFavorite).toBeTrue();
      expect(navigate).not.toHaveBeenCalled();

      favorite().triggerEventHandler('toggleFavorite', false);

      expect(wishlist.wishlistItems()).toEqual([]);
      expect(component.replacementProducts()[0].isFavorite).toBeFalse();
    });
  });

  describe('adding to the cart', () => {
    it('adds the product with the chosen quantity and confirms with a toast', () => {
      setup();
      init(apiProduct(5, { price: 120, weight: '0,4 kg' }));

      (el().querySelector('.product-card__cart-row .ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      addButton().click();
      fixture.detectChanges();

      expect(cart.cartItems().length).toBe(1);
      expect(cart.cartItems()[0].quantity).toBe(2);
      expect(cart.cartItems()[0].product).toEqual(jasmine.objectContaining({ id: 5, code: 'PN-5', price: 120, weight: '0,4 kg', inStock: true }));
      expect(trimmed(el().querySelector('ui-toast .ui-toast__message'))).toBe('Product added to cart.');
    });

    it('starts at one order step and raises the quantity in steps', () => {
      setup();
      init(apiProduct(5, { qtyStep: 5 }));
      expect(component.quantity()).toBe(5);
      const decrement = el().querySelector('.product-card__cart-row .ui-quantity-selector__btn--decrement') as HTMLButtonElement;
      expect(decrement.disabled).toBeTrue();

      (el().querySelector('.product-card__cart-row .ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      addButton().click();

      expect(cart.cartItems()[0].quantity).toBe(10);
    });

    it('caps the quantity at the order limit of the product', () => {
      setup();
      init(apiProduct(5, { quoteItemLimit: 2 }));
      const increment = () => el().querySelector('.product-card__cart-row .ui-quantity-selector__btn--increment') as HTMLButtonElement;

      increment().click();
      fixture.detectChanges();

      expect(component.quantity()).toBe(2);
      expect(increment().disabled).toBeTrue();
    });

    it('opens the cart from the toast action and hides the toast', () => {
      setup();
      init(apiProduct(5));
      addButton().click();
      fixture.detectChanges();

      (el().querySelector('.ui-toast__action-btn') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(cart.isCartOpen()).toBeTrue();
      expect(el().querySelector('ui-toast')).toBeNull();
    });

    it('hides the toast by itself after five seconds', fakeAsync(() => {
      setup();
      init(apiProduct(5));
      addButton().click();
      fixture.detectChanges();
      expect(el().querySelector('ui-toast')).not.toBeNull();

      tick(5000);
      fixture.detectChanges();

      expect(el().querySelector('ui-toast')).toBeNull();
    }));

    it('adds nothing and shows no toast for an agent who has not selected a customer', () => {
      setup({ isAgent: true });
      init(apiProduct(5));

      addButton().click();
      fixture.detectChanges();

      expect(cart.cartItems()).toEqual([]);
      expect(el().querySelector('ui-toast')).toBeNull();
      expect(notification.warning).toHaveBeenCalledWith('Please select a customer before adding products to cart.');
    });

    it('never lowers the quantity below one through the helpers', () => {
      setup();
      init(apiProduct(5));

      component.incrementQuantity();
      expect(component.quantity()).toBe(2);
      component.decrementQuantity();
      component.decrementQuantity();
      expect(component.quantity()).toBe(1);
    });
  });

  describe('a product that is currently not available', () => {
    it('shows the notice and disables "Add to Cart"', () => {
      setup();
      init(apiProduct(5, { inStock: false }));

      expect(trimmed(el().querySelector('.product-card__stock-badge'))).toBe('Currently not available');
      expect(addButton().disabled).toBeTrue();
      expect(addButton().getAttribute('title')).toBe('Currently not available');
    });

    it('refuses to add the product even when the action is triggered directly', () => {
      setup();
      init(apiProduct(5, { inStock: false }));

      component.addToCart();
      fixture.detectChanges();

      expect(cart.cartItems()).toEqual([]);
      expect(el().querySelector('ui-toast')).toBeNull();
      expect(notification.warning).toHaveBeenCalledWith('PN-5 is currently not available.');
    });

    it('keeps "Add to Cart" enabled and shows no notice for an available product', () => {
      setup();
      init(apiProduct(5, { inStock: true }));

      expect(el().querySelector('.product-card__stock-badge')).toBeNull();
      expect(addButton().disabled).toBeFalse();
      expect(addButton().hasAttribute('title')).toBeFalse();
    });

    it('treats a product without stock information as available', () => {
      setup();
      init(apiProduct(5));

      expect(component.product()?.inStock).toBeTrue();
      expect(addButton().disabled).toBeFalse();
    });
  });

  describe('wishlist and navigation', () => {
    it('adds the product to the wishlist once', () => {
      setup();
      init(apiProduct(5, { price: 120 }));
      const button = el().querySelector('.page-title__wishlist-btn') as HTMLButtonElement;

      button.click();
      button.click();

      expect(wishlist.wishlistItems()).toEqual([jasmine.objectContaining({
        productId: 5,
        productCode: 'PN-5',
        productName: 'Product 5',
        imageUrl: PLACEHOLDER,
        price: 120,
        quantity: 1,
        isFavorite: true
      })]);
    });

    it('returns to the product list from the back button', () => {
      setup();
      init(apiProduct(5));

      (el().querySelector('.page-title__back-btn') as HTMLButtonElement).click();

      expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
    });
  });

  describe('client agent switching customer', () => {
    it('reloads the product and its links with the new prices and keeps the chosen quantity', () => {
      setup({ isAgent: true });
      init(apiProduct(5, { price: 100 }));
      (el().querySelector('.product-card__cart-row .ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
      expect(component.quantity()).toBe(2);

      clientChanges$.next({ id: 9, name: 'Client 9', code: 'C9', isActive: true, isArchived: false });
      flushProduct(apiProduct(5, { price: 80 }));

      expect(trimmed(el().querySelector('.product-card__price-label'))).toBe('€ 80,00');
      expect(component.quantity()).toBe(2);
    });
  });
});
