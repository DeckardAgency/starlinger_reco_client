import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { OrderToCartService } from '@core/services/order-to-cart.service';
import { AlertService } from '@core/services/alert.service';
import { NotificationService } from '@core/services/notification.service';
import { Order } from '@core/models/order.model';
import { OrdersComponent } from './orders.component';

const ORDERS_URL = `${environment.apiBaseUrl}/api/v1/orders`;

function order(overrides: Partial<Order> & { id: number }): Order {
  return {
    '@id': `/api/v1/orders/${overrides.id}`,
    '@type': 'Order',
    orderNumber: `ORD-${overrides.id}`,
    status: 'new',
    totalAmount: 100,
    shippingAddress: '',
    billingAddress: '',
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    updatedAt: '2026-03-05T12:00:00',
    lastSavedAt: '2026-03-05T12:00:00',
    isDraft: false,
    isArchived: false,
    totalQuantity: 3,
    user: { id: 7, email: 'jane@example.com', roles: ['ROLE_CLIENT'], firstName: 'Jane', lastName: 'Doe' },
    ...overrides
  };
}

/** One order per list bucket: submitted, completed, cancelled, reversed, draft, archived. */
const MIXED_ORDERS: Order[] = [
  order({ id: 1, status: 'new' }),
  order({ id: 2, status: 'in_process' }),
  order({ id: 3, status: 'delivered' }),
  order({ id: 4, status: 'canceled' }),
  order({ id: 5, status: 'reversal' }),
  order({ id: 6, status: 'draft', isDraft: true }),
  order({ id: 7, status: 'shipped', isArchived: true }),
  order({ id: 8, status: 'delivered', isArchived: true }),
  order({ id: 9, status: 'canceled', isArchived: true })
];

describe('OrdersComponent', () => {
  let httpMock: HttpTestingController;
  let router: Router;
  let harness: RouterTestingHarness;
  let orderToCart: jasmine.SpyObj<OrderToCartService>;
  let alerts: jasmine.SpyObj<AlertService>;
  let notifications: jasmine.SpyObj<NotificationService>;
  let el: HTMLElement;

  function configure(clientInfo: { name: string; code: string } | null = { name: 'Acme', code: 'ACME' }, canShop = true): void {
    orderToCart = jasmine.createSpyObj<OrderToCartService>('OrderToCartService', ['addToCart']);
    orderToCart.addToCart.and.resolveTo({ added: 1, failed: [] });
    alerts = jasmine.createSpyObj<AlertService>('AlertService', ['confirm', 'error']);
    notifications = jasmine.createSpyObj<NotificationService>('NotificationService', ['error']);
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['getClientInfo', 'canShop']);
    auth.getClientInfo.and.returnValue(clientInfo);
    auth.canShop.and.returnValue(canShop);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'customer/orders', component: OrdersComponent },
          { path: 'customer/orders/drafts', component: OrdersComponent, data: { filter: 'drafts' } },
          { path: 'customer/orders/archive', component: OrdersComponent, data: { filter: 'archive' } },
          { path: 'customer-admin/orders', component: OrdersComponent },
          { path: 'customer-admin/orders/drafts', component: OrdersComponent, data: { filter: 'drafts' } },
          { path: 'customer-admin/orders/archive', component: OrdersComponent, data: { filter: 'archive' } }
        ]),
        { provide: AuthService, useValue: auth },
        { provide: OrderToCartService, useValue: orderToCart },
        { provide: AlertService, useValue: alerts },
        { provide: NotificationService, useValue: notifications }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  }

  /** Navigates to the page; the list request is left open for the test to answer. */
  function open(url: string): TestRequest {
    RouterTestingHarness.create(url).then(h => (harness = h));
    tick();
    el = harness.routeNativeElement as HTMLElement;
    return httpMock.expectOne(r => r.url === ORDERS_URL && r.method === 'GET');
  }

  /** Navigates to the page and answers the list request. */
  function openWith(url: string, orders: Order[] = MIXED_ORDERS): void {
    open(url).flush({ member: orders, totalItems: orders.length });
    harness.detectChanges();
    spyOn(router, 'navigate').and.resolveTo(true);
  }

  function rows(): HTMLTableRowElement[] {
    return Array.from(el.querySelectorAll<HTMLTableRowElement>('tbody tr.data-table__row'))
      .filter(row => !row.classList.contains('data-table__row--empty'));
  }

  function rowIds(): string[] {
    return rows().map(row => row.cells[0].textContent!.trim());
  }

  function rowFor(id: number): HTMLTableRowElement {
    const row = rows().find(r => r.cells[0].textContent!.trim() === String(id));
    if (!row) {
      throw new Error(`No row for order ${id}`);
    }
    return row;
  }

  function headers(): string[] {
    return Array.from(el.querySelectorAll('th .data-table__header-text')).map(h => h.textContent!.trim());
  }

  function footerInfo(): string {
    return el.querySelector('.table-footer__info')!.textContent!.trim();
  }

  function goToPage(label: string): void {
    const page = Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-pagination__page'))
      .find(b => b.textContent!.trim() === label);
    if (!page) {
      throw new Error(`No pager button for page ${label}`);
    }
    page.click();
    harness.detectChanges();
  }

  function tabLabels(): string[] {
    return Array.from(el.querySelectorAll('.ui-tabs__tab-label')).map(t => t.textContent!.trim());
  }

  function clickTab(label: string): void {
    const tab = Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-tabs__tab'))
      .find(t => t.textContent!.includes(label))!;
    tab.click();
    harness.detectChanges();
  }

  function search(text: string): void {
    const input = el.querySelector<HTMLInputElement>('.search-input__field')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
  }

  /** Opens the row menu and returns its entries. */
  function openActions(id: number): HTMLButtonElement[] {
    rowFor(id).querySelector<HTMLButtonElement>('.actions-trigger')!.click();
    harness.detectChanges();
    return Array.from(rowFor(id).querySelectorAll<HTMLButtonElement>('.dropdown-menu__item'));
  }

  function actionLabels(id: number): string[] {
    return openActions(id).map(a => a.textContent!.trim());
  }

  function runAction(id: number, label: string): void {
    const action = openActions(id).find(a => a.textContent!.trim() === label);
    if (!action) {
      throw new Error(`Order ${id} has no "${label}" action`);
    }
    action.click();
    tick();
    harness.detectChanges();
  }

  afterEach(() => httpMock.verify());

  describe('list request', () => {
    it('requests the first page of orders scoped to the company of the signed-in user', fakeAsync(() => {
      configure({ name: 'Acme', code: 'ACME' });
      const req = open('/customer/orders');

      expect(req.request.params.get('page')).toBe('1');
      expect(req.request.params.get('user.client.code')).toBe('ACME');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('sends no company filter when the user has no company', fakeAsync(() => {
      configure(null);
      const req = open('/customer/orders');

      expect(req.request.params.has('user.client.code')).toBeFalse();
      req.flush({ member: [], totalItems: 0 });
    }));

    it('says that loading failed instead of showing an empty table, and loads again on Retry', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      open('/customer/orders').flush('Server error', { status: 500, statusText: 'Server Error' });
      harness.detectChanges();

      expect(el.querySelector('ui-data-table')).toBeNull();
      expect(el.querySelector('ui-error-state .ui-empty-state__title')!.textContent!.trim()).toBe('Could not load your orders');

      el.querySelector<HTMLButtonElement>('ui-error-state .ui-empty-state__action')!.click();
      httpMock.expectOne(r => r.url === ORDERS_URL && r.method === 'GET').flush({ member: MIXED_ORDERS, totalItems: MIXED_ORDERS.length });
      tick();
      harness.detectChanges();

      expect(el.querySelector('ui-error-state')).toBeNull();
      expect(rowIds()).toEqual(['5', '4', '3', '2', '1']);
    }));

    it('fails as a whole when a later page of the collection cannot be loaded', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      open('/customer/orders').flush({
        member: [order({ id: 1 })],
        totalItems: 2,
        view: { '@id': '/api/v1/orders?page=1', '@type': 'PartialCollectionView', next: '/api/v1/orders?page=2' }
      });
      httpMock.expectOne(r => r.url === ORDERS_URL && r.params.get('page') === '2')
        .flush('Server error', { status: 502, statusText: 'Bad Gateway' });
      harness.detectChanges();

      expect(el.querySelector('ui-error-state')).not.toBeNull();
      expect(rows().length).toBe(0);
    }));

    it('asks for the largest page size and, on the orders page, for submitted orders only', fakeAsync(() => {
      configure();
      const req = open('/customer/orders');

      expect(req.request.params.get('itemsPerPage')).toBe('100');
      expect(req.request.params.get('isDraft')).toBe('false');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('asks the API for drafts only on the drafts page', fakeAsync(() => {
      configure();
      const req = open('/customer/orders/drafts');

      expect(req.request.params.get('isDraft')).toBe('true');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('sends no draft filter on the archive page', fakeAsync(() => {
      configure();
      const req = open('/customer/orders/archive');

      expect(req.request.params.has('isDraft')).toBeFalse();
      req.flush({ member: [], totalItems: 0 });
    }));

    it('shows orders beyond the first API page', fakeAsync(() => {
      configure();
      const firstPage = Array.from({ length: 30 }, (_, i) => order({ id: 100 - i }));
      open('/customer/orders').flush({
        member: firstPage,
        totalItems: 31,
        view: { '@id': '/api/v1/orders?page=1', '@type': 'PartialCollectionView', next: '/api/v1/orders?page=2' }
      });
      httpMock.expectOne(r => r.url === ORDERS_URL && r.params.get('page') === '2')
        .flush({ member: [order({ id: 70 })], totalItems: 31 });
      harness.detectChanges();

      // 31 orders: the list shows 30 per page, the oldest one is on the second page.
      expect(rowIds().length).toBe(30);
      expect(footerInfo()).toBe('Showing 1 to 30 from 31 results');

      goToPage('2');

      expect(rowIds()).toEqual(['70']);
      expect(footerInfo()).toBe('Showing 31 to 31 from 31 results');
    }));
  });

  describe('paging', () => {
    const many = (count: number, overrides: Partial<Order> = {}) =>
      Array.from({ length: count }, (_, i) => order({ id: i + 1, ...overrides }));

    it('shows no pager when the list fits on one page', fakeAsync(() => {
      configure();
      openWith('/customer/orders', many(30));

      expect(el.querySelector('ui-pagination')).toBeNull();
      expect(footerInfo()).toBe('Showing 1 to 30 from 30 results');
    }));

    it('returns to the first page when the tab changes', fakeAsync(() => {
      configure();
      openWith('/customer/orders', [...many(40), ...Array.from({ length: 35 }, (_, i) => order({ id: 100 + i, status: 'delivered' }))]);
      goToPage('3');
      expect(footerInfo()).toBe('Showing 61 to 75 from 75 results');

      clickTab('Completed');

      expect(footerInfo()).toBe('Showing 1 to 30 from 35 results');
      expect(rowIds()[0]).toBe('134');
    }));

    it('returns to the first page when the search text changes', fakeAsync(() => {
      configure();
      openWith('/customer/orders', many(65));
      goToPage('3');

      search('ord-1');

      // ORD-1 and ORD-10 to ORD-19
      expect(footerInfo()).toBe('Showing 1 to 11 from 11 results');
    }));

    it('falls back to the previous page when the last row of the last page is archived', fakeAsync(() => {
      configure();
      openWith('/customer/orders', many(31));
      goToPage('2');
      expect(rowIds()).toEqual(['1']);

      runAction(1, 'Archive');
      httpMock.expectOne(`${ORDERS_URL}/1`).flush(order({ id: 1, isArchived: true }));
      harness.detectChanges();

      expect(rowIds().length).toBe(30);
      expect(footerInfo()).toBe('Showing 1 to 30 from 30 results');
    }));
  });

  describe('orders page', () => {
    it('lists submitted orders latest first and leaves out drafts and archived orders', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      expect(el.querySelector('.list-header__title')!.textContent).toContain('Orders');
      expect(rowIds()).toEqual(['5', '4', '3', '2', '1']);
    }));

    it('renders date, reference, customer, quantity, total and status of an order', fakeAsync(() => {
      configure();
      openWith('/customer/orders', [
        order({ id: 12, orderNumber: 'ORD-2026-0012', status: 'waiting_for_payment', totalAmount: 1234.5, totalQuantity: 9 })
      ]);

      const text = rowFor(12).textContent!;
      expect(text).toContain('05-03-2026');
      expect(text).toContain('ORD-2026-0012');
      expect(text).toContain('Jane Doe');
      expect(text).toContain('9');
      expect(text).toContain('\u20ac1,234.50');
      expect(text).toContain('Waiting for Payment');
    }));

    it('shows items plus delivery as the order total', fakeAsync(() => {
      configure();
      openWith('/customer/orders', [order({ id: 13, totalAmount: 1234.5, deliveryCost: 40 })]);

      expect(rowFor(13).textContent!).toContain('\u20ac1,274.50');
    }));

    it('offers the Latest, Completed and Cancelled tabs', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      expect(tabLabels()).toEqual(['Latest', 'Completed', 'Cancelled']);
    }));

    it('shows only delivered orders on the Completed tab', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      clickTab('Completed');

      expect(rowIds()).toEqual(['3']);
    }));

    it('shows cancelled and reversed orders on the Cancelled tab', fakeAsync(() => {
      configure();
      openWith('/customer/orders', [...MIXED_ORDERS, order({ id: 10, status: 'cancelled' })]);

      clickTab('Cancelled');

      expect(rowIds()).toEqual(['10', '5', '4']);
      expect(rowFor(10).textContent).toContain('Cancelled');
      expect(rowFor(5).textContent).toContain('Reversal');
    }));

    it('filters the list by the search text across order number and status', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      search('ord-2');
      expect(rowIds()).toEqual(['2']);

      search('delivered');
      expect(rowIds()).toEqual(['3']);

      search('');
      expect(rowIds()).toEqual(['5', '4', '3', '2', '1']);
    }));

    it('sorts by total when the Total header is clicked, ascending first', fakeAsync(() => {
      configure();
      openWith('/customer/orders', [
        order({ id: 1, totalAmount: 300 }),
        order({ id: 2, totalAmount: 100 }),
        order({ id: 3, totalAmount: 200 })
      ]);
      const totalHeader = Array.from(el.querySelectorAll<HTMLElement>('th'))
        .find(th => th.textContent!.trim() === 'Total')!;

      totalHeader.click();
      harness.detectChanges();
      expect(rowIds()).toEqual(['2', '3', '1']);

      totalHeader.click();
      harness.detectChanges();
      expect(rowIds()).toEqual(['1', '3', '2']);
    }));

    it('hides the "On behalf of" column when no order was placed for a managed customer', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      expect(headers()).not.toContain('On behalf of');
    }));

    it('shows the customers and the checkout reference of agent orders', fakeAsync(() => {
      configure();
      openWith('/customer/orders', [
        order({ id: 21, onBehalfOfClientNames: ['Beta GmbH', 'Gamma AG'], checkoutReference: 'CHK-77' }),
        order({ id: 22 })
      ]);

      expect(headers()).toContain('On behalf of');
      expect(rowFor(21).textContent).toContain('Beta GmbH, Gamma AG');
      expect(rowFor(21).textContent).toContain('CHK-77');
      expect(rowFor(22).textContent).not.toContain('CHK-');
    }));

    it('applies the search query parameter to the list (link from the customer details page)', fakeAsync(() => {
      configure();
      openWith('/customer/orders?search=Beta%20GmbH', [
        order({ id: 21, onBehalfOfClientNames: ['Beta GmbH'] }),
        order({ id: 22, onBehalfOfClientNames: ['Gamma AG'] })
      ]);

      expect(el.querySelector<HTMLInputElement>('.search-input__field')!.value).toBe('Beta GmbH');
      expect(rowIds()).toEqual(['21']);
    }));

    it('offers View, Repeat order and Archive, but no Delete, for a submitted order in the customer view', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      expect(actionLabels(1)).toEqual(['View', 'Repeat order', 'Archive']);
    }));

    it('offers View, Repeat order and Archive, but no Delete, for a submitted order in the company admin view', fakeAsync(() => {
      configure();
      openWith('/customer-admin/orders');

      expect(actionLabels(1)).toEqual(['View', 'Repeat order', 'Archive']);
    }));

    it('offers no Repeat order to a user who cannot order', fakeAsync(() => {
      configure(undefined, false);
      openWith('/customer/orders');

      expect(actionLabels(1)).toEqual(['View', 'Archive']);
    }));

    it('repeats an order: loads it in full and puts its lines into the cart', fakeAsync(() => {
      configure();
      openWith('/customer/orders');
      const full = order({ id: 3, status: 'delivered', items: [] });

      runAction(3, 'Repeat order');
      const req = httpMock.expectOne(`${ORDERS_URL}/3`);
      expect(req.request.method).toBe('GET');
      req.flush(full);
      tick();

      expect(orderToCart.addToCart).toHaveBeenCalledOnceWith(full);
    }));

    it('opens the order under /customer/orders from the customer view', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      runAction(2, 'View');

      expect(router.navigate).toHaveBeenCalledWith(['/customer/orders', 2]);
    }));

    it('opens the order under /customer-admin/orders from the company admin view', fakeAsync(() => {
      configure();
      openWith('/customer-admin/orders');

      runAction(2, 'View');

      expect(router.navigate).toHaveBeenCalledWith(['/customer-admin/orders', 2]);
    }));

    it('archives an order with a merge patch and removes it from the list', fakeAsync(() => {
      configure();
      openWith('/customer/orders');

      runAction(2, 'Archive');

      const req = httpMock.expectOne(`${ORDERS_URL}/2`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ isArchived: true });
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      req.flush(order({ id: 2, isArchived: true }));
      harness.detectChanges();

      expect(rowIds()).toEqual(['5', '4', '3', '1']);
    }));

    it('keeps the order in the list when archiving fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      openWith('/customer/orders');

      runAction(2, 'Archive');
      httpMock.expectOne(`${ORDERS_URL}/2`).flush({ detail: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
      harness.detectChanges();

      expect(rowIds()).toContain('2');
      expect(notifications.error).toHaveBeenCalledOnceWith('Forbidden');
    }));
  });

  describe('drafts page', () => {
    it('lists only drafts, without tabs', fakeAsync(() => {
      configure();
      openWith('/customer/orders/drafts');

      expect(el.querySelector('.list-header__title')!.textContent).toContain('Drafts');
      expect(rowIds()).toEqual(['6']);
      expect(rowFor(6).textContent).toContain('Draft');
      expect(el.querySelector('ui-tabs')).toBeNull();
    }));

    it('treats an order flagged isDraft as a draft whatever its status says', fakeAsync(() => {
      configure();
      openWith('/customer/orders/drafts', [order({ id: 30, status: 'new', isDraft: true })]);

      expect(rowIds()).toEqual(['30']);
    }));

    for (const base of ['/customer', '/customer-admin']) {
      it(`offers View, Add to Cart and Delete for a draft under ${base}`, fakeAsync(() => {
        configure();
        openWith(`${base}/orders/drafts`);

        expect(actionLabels(6)).toEqual(['View', 'Add to Cart', 'Delete']);
      }));
    }

    it('deletes a draft after confirmation and removes it from the list', fakeAsync(() => {
      configure();
      alerts.confirm.and.resolveTo(true);
      openWith('/customer/orders/drafts');

      runAction(6, 'Delete');

      expect(alerts.confirm).toHaveBeenCalledWith('Are you sure you want to delete order "ORD-6"?', 'Delete');
      const req = httpMock.expectOne(`${ORDERS_URL}/6`);
      expect(req.request.method).toBe('DELETE');
      req.flush(null, { status: 204, statusText: 'No Content' });
      harness.detectChanges();

      expect(rowIds()).toEqual([]);
    }));

    it('sends no delete request when the confirmation is declined', fakeAsync(() => {
      configure();
      alerts.confirm.and.resolveTo(false);
      openWith('/customer/orders/drafts');

      runAction(6, 'Delete');

      httpMock.expectNone(`${ORDERS_URL}/6`);
      expect(rowIds()).toEqual(['6']);
    }));

    it('keeps the draft in the list when the API refuses to delete it', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      alerts.confirm.and.resolveTo(true);
      openWith('/customer/orders/drafts');

      runAction(6, 'Delete');
      httpMock.expectOne(`${ORDERS_URL}/6`).flush({ detail: 'Not allowed' }, { status: 403, statusText: 'Forbidden' });
      harness.detectChanges();

      expect(rowIds()).toEqual(['6']);
      expect(notifications.error).toHaveBeenCalledOnceWith('Not allowed');
    }));

    it('loads the full draft and puts its lines into the cart', fakeAsync(() => {
      configure();
      openWith('/customer/orders/drafts');
      const fullDraft = order({ id: 6, status: 'draft', isDraft: true, items: [] });

      runAction(6, 'Add to Cart');
      const req = httpMock.expectOne(`${ORDERS_URL}/6`);
      expect(req.request.method).toBe('GET');
      req.flush(fullDraft);
      tick();

      expect(orderToCart.addToCart).toHaveBeenCalledOnceWith(fullDraft);
    }));

    it('leaves the cart alone when the draft cannot be loaded', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      openWith('/customer/orders/drafts');

      runAction(6, 'Add to Cart');
      httpMock.expectOne(`${ORDERS_URL}/6`).flush(null, { status: 404, statusText: 'Not Found' });

      expect(orderToCart.addToCart).not.toHaveBeenCalled();
      expect(notifications.error).toHaveBeenCalledOnceWith('The order could not be loaded. Please try again.');
      expect(router.navigate).not.toHaveBeenCalled();
    }));
  });

  describe('archive page', () => {
    it('lists only archived orders under the All, Completed and Cancelled tabs', fakeAsync(() => {
      configure();
      openWith('/customer/orders/archive');

      expect(el.querySelector('.list-header__title')!.textContent).toContain('Archive');
      expect(tabLabels()).toEqual(['All', 'Completed', 'Cancelled']);
      expect(rowIds()).toEqual(['9', '8', '7']);

      clickTab('Completed');
      expect(rowIds()).toEqual(['8']);

      clickTab('Cancelled');
      expect(rowIds()).toEqual(['9']);
    }));

    for (const base of ['/customer', '/customer-admin']) {
      it(`offers View, Repeat order and Unarchive, but no Delete, for an archived order under ${base}`, fakeAsync(() => {
        configure();
        openWith(`${base}/orders/archive`);

        expect(actionLabels(7)).toEqual(['View', 'Repeat order', 'Unarchive']);
      }));
    }

    it('unarchives an order with a merge patch and removes it from the archive', fakeAsync(() => {
      configure();
      openWith('/customer/orders/archive');

      runAction(7, 'Unarchive');

      const req = httpMock.expectOne(`${ORDERS_URL}/7`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ isArchived: false });
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      req.flush(order({ id: 7, isArchived: false }));
      harness.detectChanges();

      expect(rowIds()).toEqual(['9', '8']);
    }));

    it('keeps the order in the archive when unarchiving fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      openWith('/customer/orders/archive');

      runAction(7, 'Unarchive');
      httpMock.expectOne(`${ORDERS_URL}/7`).flush(null, { status: 500, statusText: 'Server Error' });
      harness.detectChanges();

      expect(rowIds()).toEqual(['9', '8', '7']);
      expect(notifications.error).toHaveBeenCalledOnceWith('The order could not be restored from the archive. Please try again.');
    }));
  });

  describe('Excel export', () => {
    let downloadName: string;
    let anchorClick: jasmine.Spy;

    function clickExport(): TestRequest {
      downloadName = '';
      anchorClick = spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
        downloadName = this.download;
      });
      spyOn(window.URL, 'createObjectURL').and.returnValue('blob:orders-export');
      spyOn(window.URL, 'revokeObjectURL');

      el.querySelector<HTMLButtonElement>('ui-list-header button.btn--icon')!.click();
      return httpMock.expectOne(r => r.url === `${ORDERS_URL}/export/excel`);
    }

    it('exports the active orders of the company as an Excel download', fakeAsync(() => {
      configure({ name: 'Acme', code: 'ACME' });
      openWith('/customer/orders');

      const req = clickExport();

      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.headers.get('Accept')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      expect(req.request.params.get('user.client.code')).toBe('ACME');
      expect(req.request.params.get('isDraft')).toBe('false');
      expect(req.request.params.getAll('status[]')).toEqual([
        'new', 'in_process', 'waiting_for_payment', 'paid', 'ready_for_shipment', 'shipped'
      ]);
      expect(req.request.params.has('orderNumber')).toBeFalse();

      req.flush(new Blob(['xlsx']));

      expect(anchorClick).toHaveBeenCalledTimes(1);
      expect(downloadName).toMatch(/^orders-export-\d{4}-\d{2}-\d{2}\.xlsx$/);
      expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('blob:orders-export');
    }));

    it('passes the search text and the sort order to the export', fakeAsync(() => {
      configure();
      openWith('/customer/orders');
      search('ORD-2');
      Array.from(el.querySelectorAll<HTMLElement>('th')).find(th => th.textContent!.trim() === 'Total')!.click();
      harness.detectChanges();

      const req = clickExport();

      expect(req.request.params.get('orderNumber')).toBe('ORD-2');
      expect(req.request.params.get('order[total]')).toBe('asc');
      req.flush(new Blob(['xlsx']));
    }));

    it('exports drafts from the drafts page', fakeAsync(() => {
      configure();
      openWith('/customer/orders/drafts');

      const req = clickExport();

      expect(req.request.params.get('isDraft')).toBe('true');
      expect(req.request.params.has('status[]')).toBeFalse();
      req.flush(new Blob(['xlsx']));
    }));

    it('limits the export to archived orders on the archive page', fakeAsync(() => {
      configure();
      openWith('/customer/orders/archive');

      const req = clickExport();

      expect(req.request.params.get('isArchived')).toBe('true');
      req.flush(new Blob(['xlsx']));
    }));

    it('starts no download when the export fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      configure();
      openWith('/customer/orders');

      clickExport().flush(new Blob(['error']), { status: 500, statusText: 'Server Error' });

      expect(anchorClick).not.toHaveBeenCalled();
      expect(notifications.error).toHaveBeenCalledOnceWith('The export could not be created. Please try again.');
    }));
  });
});
