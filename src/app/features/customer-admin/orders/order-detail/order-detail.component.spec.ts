import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { OrderToCartService } from '@core/services/order-to-cart.service';
import { AlertService } from '@core/services/alert.service';
import { Order, OrderDocument, OrderItem } from '@core/models/order.model';
import { OrderDetailComponent } from './order-detail.component';

const ORDERS_URL = `${environment.apiBaseUrl}/api/v1/orders`;

function item(overrides: Partial<OrderItem> & { id: number }): OrderItem {
  return {
    '@id': `/api/v1/order_items/${overrides.id}`,
    '@type': 'OrderItem',
    product: {
      '@id': '/api/v1/products/1',
      '@type': 'Product',
      id: 1,
      name: 'Feed screw',
      partNo: 'FS-100',
      weight: '2.5 kg',
      price: 50
    },
    quantity: 2,
    unitPrice: 50,
    subtotal: 100,
    createdAt: '2026-03-05T12:00:00',
    updatedAt: '2026-03-05T12:00:00',
    ...overrides
  };
}

function order(overrides: Partial<Order> = {}): Order {
  return {
    '@id': '/api/v1/orders/42',
    '@type': 'Order',
    id: 42,
    orderNumber: 'ORD-2026-0042',
    status: 'in_process',
    totalAmount: 1350.5,
    shippingAddress: '',
    billingAddress: '',
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    updatedAt: '2026-03-05T12:00:00',
    lastSavedAt: '2026-03-05T12:00:00',
    isDraft: false,
    user: { id: 7, email: 'jane@example.com', roles: ['ROLE_CLIENT'], firstName: 'Jane', lastName: 'Doe' },
    items: [
      item({ id: 1 }),
      item({
        id: 2,
        product: { '@id': '/api/v1/products/2', '@type': 'Product', id: 2, name: 'Filter disc', partNo: 'FD-7', weight: '', price: 1250.5 },
        quantity: 1,
        unitPrice: 1250.5,
        subtotal: 1250.5
      })
    ],
    logs: [],
    ...overrides
  };
}

function confirmation(overrides: Partial<OrderDocument> & { id: number }): OrderDocument {
  return {
    type: 'order_confirmation',
    // No UTC offset, like the order dates above
    createdAt: '2026-03-09T12:00:00',
    url: `/api/v1/orders/42/documents/${overrides.id}`,
    ...overrides
  };
}

describe('OrderDetailComponent', () => {
  let httpMock: HttpTestingController;
  let router: Router;
  let harness: RouterTestingHarness;
  let orderToCart: jasmine.SpyObj<OrderToCartService>;
  let canShop: boolean;
  let alerts: jasmine.SpyObj<AlertService>;
  let el: HTMLElement;

  beforeEach(() => {
    orderToCart = jasmine.createSpyObj<OrderToCartService>('OrderToCartService', ['addToCart']);
    orderToCart.addToCart.and.resolveTo({ added: 1, failed: [] });
    alerts = jasmine.createSpyObj<AlertService>('AlertService', ['confirm', 'error']);
    canShop = true;
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['getClientInfo', 'canShop']);
    auth.canShop.and.callFake(() => canShop);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'customer/orders/:id', component: OrderDetailComponent },
          { path: 'customer-admin/orders/:id', component: OrderDetailComponent }
        ]),
        { provide: AuthService, useValue: auth },
        { provide: OrderToCartService, useValue: orderToCart },
        { provide: AlertService, useValue: alerts }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => httpMock.verify());

  /** Navigates to the page; the order request is left open for the test to answer. */
  function open(url: string, id = 42): TestRequest {
    RouterTestingHarness.create(url).then(h => (harness = h));
    tick();
    el = harness.routeNativeElement as HTMLElement;
    return httpMock.expectOne(`${ORDERS_URL}/${id}`);
  }

  function openWith(data: Order, url = '/customer/orders/42'): void {
    open(url, data.id).flush(data);
    harness.detectChanges();
    spyOn(router, 'navigate').and.resolveTo(true);
  }

  function text(selector: string): string {
    return (el.querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function button(label: string): HTMLButtonElement | undefined {
    return Array.from(el.querySelectorAll<HTMLButtonElement>('.section-header ui-button button'))
      .find(b => b.textContent!.trim() === label);
  }

  function productRows(): string[][] {
    return Array.from(el.querySelectorAll<HTMLTableRowElement>('.products-table tbody tr'))
      .map(row => Array.from(row.cells).map(cell => cell.textContent!.trim()));
  }

  it('requests the order named in the URL', fakeAsync(() => {
    const req = open('/customer/orders/42');

    expect(req.request.method).toBe('GET');
    req.flush(order());
  }));

  it('renders nothing of the order while it is loading', fakeAsync(() => {
    const req = open('/customer/orders/42');
    harness.detectChanges();

    expect(el.querySelector('.order-detail-page')).toBeNull();
    req.flush(order());
  }));

  it('shows id, status, reference, creation date and number of parts', fakeAsync(() => {
    openWith(order());

    expect(text('.section-header__title')).toBe('Order ID: #42');
    expect(text('.section-header__title-group')).toContain('In Process');
    expect(text('.order-info-row__left')).toContain('Internal reference number: ORD-2026-0042');
    expect(text('.order-info-row__right')).toContain('Date created: 05-03-2026');
    expect(text('.order-info-row__right')).toContain('Parts ordered: 3');
  }));

  it('lists the ordered products with part number, weight, quantity and prices', fakeAsync(() => {
    openWith(order());

    expect(text('.product-group__title')).toBe('Order Items');
    const rows = productRows();
    expect(rows.length).toBe(2);
    expect(rows[0].slice(0, 4)).toEqual(['FS-100', 'Feed screw', '2.5 kg', '2']);
    expect(rows[1].slice(0, 4)).toEqual(['FD-7', 'Filter disc', '-', '1']);
    // Prices go through the shared euro formatter; only the amounts are asserted here
    expect(rows[0][4]).toContain('50');
    expect(rows[1][6]).toMatch(/1[.,\s]?250/);
    expect(text('.total-price-row__value')).toMatch(/1[.,\s]?350/);
    expect(el.querySelector('.total-price-row--delivery')).toBeNull();
  }));

  it('adds the delivery charge to the total, like the order amount of the old shop', fakeAsync(() => {
    openWith(order({ deliveryCost: 25 }));

    expect(text('.total-price-row--delivery .total-price-row__label')).toBe('Delivery');
    expect(text('.total-price-row--delivery .total-price-row__value')).toContain('25');
    // 1350.50 items + 25.00 delivery
    expect(text('.total-price-row:not(.total-price-row--delivery) .total-price-row__value')).toMatch(/1[.,\s]?375[.,]50/);
  }));

  it('collapses and expands a product group', fakeAsync(() => {
    openWith(order());
    const toggle = el.querySelector<HTMLButtonElement>('.product-group__toggle')!;

    toggle.click();
    harness.detectChanges();
    expect(el.querySelector('.products-table')).toBeNull();
    expect(toggle.textContent).toContain('Open');

    toggle.click();
    harness.detectChanges();
    expect(el.querySelector('.products-table')).not.toBeNull();
    expect(toggle.textContent).toContain('Close');
  }));

  it('groups the items of an agent order by customer and names the customers', fakeAsync(() => {
    openWith(order({
      onBehalfOfClientNames: ['Beta GmbH', 'Gamma AG'],
      checkoutReference: 'CHK-77',
      items: [
        item({ id: 1, onBehalfOfClient: { id: 5, name: 'Beta GmbH', code: 'BETA' } }),
        item({ id: 2, onBehalfOfClient: { id: 6, name: 'Gamma AG' } }),
        item({ id: 3, onBehalfOfClient: { id: 5, name: 'Beta GmbH', code: 'BETA' } }),
        item({ id: 4, onBehalfOfClient: null })
      ]
    }));

    const groups = Array.from(el.querySelectorAll('.product-group'));
    expect(groups.map(g => g.querySelector('.product-group__title')!.textContent!.trim()))
      .toEqual(['Customer: Beta GmbH (BETA)', 'Customer: Gamma AG', 'My company']);
    expect(groups.map(g => g.querySelectorAll('tbody tr').length)).toEqual([2, 1, 1]);
    expect(text('.order-info-row__left')).toContain('On behalf of: Beta GmbH, Gamma AG');
    expect(text('.order-info-row__left')).toContain('Checkout ref: CHK-77');
  }));

  it('shows neither customers nor a checkout reference for an ordinary order', fakeAsync(() => {
    openWith(order());

    expect(text('.order-info-row__left')).not.toContain('On behalf of');
    expect(text('.order-info-row__left')).not.toContain('Checkout ref');
  }));

  it('shows the payment date of a paid order', fakeAsync(() => {
    openWith(order({ status: 'paid', paidAt: '2026-03-09T12:00:00' }));

    expect(text('.section-header__title-group')).toContain('Paid');
    expect(text('.order-info-row__right')).toContain('Paid on Mar 9, 2026');
  }));

  it('shows the status history with the comment or the status change', fakeAsync(() => {
    openWith(order({
      logs: [
        { '@id': '/l/1', '@type': 'OrderLog', id: 1, previousStatus: 'new', newStatus: 'in_process', comment: '', createdAt: '2026-03-06T09:30:00' },
        { '@id': '/l/2', '@type': 'OrderLog', id: 2, previousStatus: 'in_process', newStatus: 'shipped', comment: 'Left the warehouse', createdAt: '2026-03-07T14:05:00' }
      ]
    }));

    const logs = Array.from(el.querySelectorAll('.log-section__table tbody tr')).map(r => r.textContent!.replace(/\s+/g, ' ').trim());
    expect(logs.length).toBe(2);
    expect(logs[0]).toContain('In Process');
    expect(logs[0]).toContain('06-03-2026|09:30');
    expect(logs[0]).toContain('Status changed from new to in_process');
    expect(logs[1]).toContain('Shipped');
    expect(logs[1]).toContain('07-03-2026|14:05');
    expect(logs[1]).toContain('Left the warehouse');
  }));

  describe('shipment tracking', () => {
    function trackingRows(): string[][] {
      return Array.from(el.querySelectorAll('.tracking-card__row')).map(row => [
        row.querySelector('.tracking-card__label')!.textContent!.trim(),
        row.querySelector('.tracking-card__value')!.textContent!.trim()
      ]);
    }

    it('is hidden while the order has no tracking number', fakeAsync(() => {
      openWith(order());

      expect(el.querySelector('.tracking-card')).toBeNull();
    }));

    it('shows carrier, tracking number, dispatch date and the tracking link', fakeAsync(() => {
      openWith(order({
        status: 'shipped',
        trackingNumber: '1234567890',
        trackingCarrier: 'DHL Express',
        trackingUrl: 'https://tracking.example.com/1234567890',
        dispatchedAt: '2026-03-07T12:00:00'
      }));

      expect(trackingRows()).toEqual([
        ['Carrier', 'DHL Express'],
        ['Tracking number', '1234567890'],
        ['Dispatched', '07-03-2026']
      ]);
      const link = el.querySelector<HTMLAnchorElement>('.tracking-card__cta')!;
      expect(link.getAttribute('href')).toBe('https://tracking.example.com/1234567890');
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
    }));

    it('omits the link and the timeline when the carrier provides neither', fakeAsync(() => {
      openWith(order({ status: 'shipped', trackingNumber: '1234567890' }));

      expect(trackingRows()).toEqual([['Carrier', '-'], ['Tracking number', '1234567890']]);
      expect(el.querySelector('.tracking-card__cta')).toBeNull();
      expect(el.querySelector('.tracking-card__timeline')).toBeNull();
    }));

    it('lists the shipment events with readable status, time, location and description', fakeAsync(() => {
      openWith({
        ...order({ status: 'shipped', trackingNumber: '1234567890' }),
        trackingEvents: [
          { id: 1, status: 'in_transit', description: 'Departed facility', location: 'Vienna', occurredAt: '2026-03-08T08:15:00' },
          { id: 2, status: 'delivered', description: null, location: null, occurredAt: '2026-03-09T16:40:00' }
        ]
      } as Order);

      const events = Array.from(el.querySelectorAll('.tracking-timeline__event')).map(e => e.textContent!.replace(/\s+/g, ' ').trim());
      expect(events.length).toBe(2);
      expect(events[0]).toContain('In Transit');
      expect(events[0]).toContain('08-03-2026 | 08:15');
      expect(events[0]).toContain('Vienna');
      expect(events[0]).toContain('Departed facility');
      expect(events[1]).toContain('Delivered');
      expect(el.querySelectorAll('.tracking-timeline__location').length).toBe(1);
    }));
  });

  describe('actions', () => {
    it('offers Download and Repeat order, not Add to Cart, for a placed order', fakeAsync(() => {
      openWith(order({ status: 'new' }));

      expect(button('Download')).toBeDefined();
      expect(button('Repeat order')).toBeDefined();
      expect(button('Add to Cart')).toBeUndefined();
    }));

    it('offers Add to Cart, not Repeat order, for an order with status draft', fakeAsync(() => {
      openWith(order({ status: 'draft' }));

      expect(button('Add to Cart')).toBeDefined();
      expect(button('Repeat order')).toBeUndefined();
    }));

    it('offers neither to a user who cannot order', fakeAsync(() => {
      canShop = false;
      openWith(order({ status: 'new' }));

      expect(button('Repeat order')).toBeUndefined();
      expect(button('Download')).toBeDefined();
    }));

    it('repeats a placed order: its lines go into the cart', fakeAsync(() => {
      const placed = order({ status: 'delivered' });
      openWith(placed);

      button('Repeat order')!.click();
      tick();

      expect(orderToCart.addToCart).toHaveBeenCalledOnceWith(placed);
    }));

    it('puts the lines of a draft into the cart the same way', fakeAsync(() => {
      const draft = order({ status: 'new', isDraft: true });
      openWith(draft);

      button('Add to Cart')!.click();
      tick();

      expect(orderToCart.addToCart).toHaveBeenCalledOnceWith(draft);
    }));

    it('downloads the PDF of the order and opens it in a new tab', fakeAsync(() => {
      openWith(order());
      spyOn(window.URL, 'createObjectURL').and.returnValue('blob:order-pdf');
      const revoke = spyOn(window.URL, 'revokeObjectURL');
      const windowOpen = spyOn(window, 'open');

      button('Download')!.click();

      const req = httpMock.expectOne(`${ORDERS_URL}/42/export/pdf`);
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.headers.get('Accept')).toBe('application/pdf');
      req.flush(new Blob(['%PDF']));

      expect(windowOpen).toHaveBeenCalledOnceWith('blob:order-pdf', '_blank');
      expect(revoke).not.toHaveBeenCalled();
      tick(60000);
      expect(revoke).toHaveBeenCalledOnceWith('blob:order-pdf');
    }));

    it('tells the user when the PDF cannot be generated', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      openWith(order());
      const windowOpen = spyOn(window, 'open');

      button('Download')!.click();
      httpMock.expectOne(`${ORDERS_URL}/42/export/pdf`).flush(new Blob(['error']), { status: 500, statusText: 'Server Error' });

      expect(alerts.error).toHaveBeenCalledOnceWith('Failed to generate PDF.');
      expect(windowOpen).not.toHaveBeenCalled();
    }));

    it('goes back to the company admin order list from the company admin view', fakeAsync(() => {
      openWith(order(), '/customer-admin/orders/42');

      el.querySelector<HTMLButtonElement>('.section-header__left ui-button button')!.click();

      expect(router.navigate).toHaveBeenCalledWith(['/customer-admin/orders']);
    }));

    it('goes back to the customer order list from the customer view', fakeAsync(() => {
      openWith(order());

      el.querySelector<HTMLButtonElement>('.section-header__left ui-button button')!.click();

      expect(router.navigate).toHaveBeenCalledWith(['/customer/orders']);
    }));

    for (const base of ['/customer', '/customer-admin']) {
      it(`links the breadcrumbs to the order list under ${base}`, fakeAsync(() => {
        openWith(order(), `${base}/orders/42`);

        const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.ui-breadcrumbs__link:not(.ui-breadcrumbs__link--home)'));
        expect(links.map(a => a.getAttribute('href'))).toEqual([`${base}/orders`, `${base}/orders`]);
      }));

      it(`goes back to the drafts list from a draft under ${base}`, fakeAsync(() => {
        openWith(order({ status: 'draft', isDraft: true }), `${base}/orders/42`);

        el.querySelector<HTMLButtonElement>('.section-header__left ui-button button')!.click();

        expect(router.navigate).toHaveBeenCalledWith([`${base}/orders/drafts`]);
      }));

      it(`goes back to the archive from an archived order under ${base}`, fakeAsync(() => {
        openWith(order({ isArchived: true }), `${base}/orders/42`);

        el.querySelector<HTMLButtonElement>('.section-header__left ui-button button')!.click();

        expect(router.navigate).toHaveBeenCalledWith([`${base}/orders/archive`]);
      }));
    }
  });

  describe('order confirmation', () => {
    function confirmationButton(): HTMLButtonElement | undefined {
      return Array.from(el.querySelectorAll<HTMLButtonElement>('.section-header ui-button button'))
        .find(b => b.textContent!.trim().startsWith('Order confirmation'));
    }

    function footerButton(): HTMLButtonElement | null {
      return el.querySelector<HTMLButtonElement>('ui-mobile-footer .mobile-footer__btn--secondary');
    }

    it('is not offered while the order has no documents', fakeAsync(() => {
      openWith(order({ documents: [] }));

      expect(confirmationButton()).toBeUndefined();
      expect(footerButton()).toBeNull();
    }));

    it('is not offered when the order comes without a document list', fakeAsync(() => {
      openWith(order());

      expect(confirmationButton()).toBeUndefined();
      expect(footerButton()).toBeNull();
    }));

    it('is not offered for a document of another kind', fakeAsync(() => {
      openWith(order({ documents: [{ ...confirmation({ id: 7 }), type: 'invoice' as OrderDocument['type'] }] }));

      expect(confirmationButton()).toBeUndefined();
      expect(footerButton()).toBeNull();
    }));

    it('is offered with its arrival date in the header and in the mobile footer', fakeAsync(() => {
      openWith(order({ documents: [confirmation({ id: 7 })] }));

      expect(confirmationButton()!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Order confirmation (PDF) Mar 9, 2026');
      expect(footerButton()!.textContent!.trim()).toBe('Order confirmation');
      expect(button('Download')).toBeDefined();
    }));

    it('downloads the document and opens it in a new tab', fakeAsync(() => {
      openWith(order({ documents: [confirmation({ id: 7 })] }));
      spyOn(window.URL, 'createObjectURL').and.returnValue('blob:confirmation-pdf');
      const revoke = spyOn(window.URL, 'revokeObjectURL');
      const windowOpen = spyOn(window, 'open');

      confirmationButton()!.click();

      const req = httpMock.expectOne(`${ORDERS_URL}/42/documents/7`);
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.headers.get('Accept')).toBe('application/pdf');
      req.flush(new Blob(['%PDF']));

      expect(windowOpen).toHaveBeenCalledOnceWith('blob:confirmation-pdf', '_blank');
      expect(revoke).not.toHaveBeenCalled();
      tick(60000);
      expect(revoke).toHaveBeenCalledOnceWith('blob:confirmation-pdf');
    }));

    it('downloads the newest document when the ERP sent the confirmation more than once', fakeAsync(() => {
      openWith(order({
        documents: [
          confirmation({ id: 7, createdAt: '2026-03-09T12:00:00' }),
          confirmation({ id: 9, createdAt: '2026-03-11T08:30:00' }),
          confirmation({ id: 8, createdAt: '2026-03-10T12:00:00' })
        ]
      }));
      spyOn(window, 'open');

      expect(confirmationButton()!.textContent).toContain('Mar 11, 2026');
      confirmationButton()!.click();

      httpMock.expectOne(`${ORDERS_URL}/42/documents/9`).flush(new Blob(['%PDF']));
      tick(60000);
    }));

    it('takes the higher id when two documents arrived at the same moment', fakeAsync(() => {
      openWith(order({ documents: [confirmation({ id: 12 }), confirmation({ id: 11 })] }));
      spyOn(window, 'open');

      confirmationButton()!.click();

      httpMock.expectOne(`${ORDERS_URL}/42/documents/12`).flush(new Blob(['%PDF']));
      tick(60000);
    }));

    it('downloads the document from the mobile footer as well', fakeAsync(() => {
      openWith(order({ documents: [confirmation({ id: 7 })] }));
      const windowOpen = spyOn(window, 'open');

      footerButton()!.click();

      httpMock.expectOne(`${ORDERS_URL}/42/documents/7`).flush(new Blob(['%PDF']));
      expect(windowOpen).toHaveBeenCalledTimes(1);
      tick(60000);
    }));

    it('tells the user when the document cannot be downloaded', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      openWith(order({ documents: [confirmation({ id: 7 })] }));
      const windowOpen = spyOn(window, 'open');

      confirmationButton()!.click();
      httpMock.expectOne(`${ORDERS_URL}/42/documents/7`).flush(new Blob(['error']), { status: 404, statusText: 'Not Found' });

      expect(alerts.error).toHaveBeenCalledOnceWith('Failed to download the order confirmation.');
      expect(windowOpen).not.toHaveBeenCalled();
    }));

    it('requests nothing when asked for a confirmation the order does not have', fakeAsync(() => {
      openWith(order({ documents: [] }));

      (harness.routeDebugElement!.componentInstance as OrderDetailComponent).onDownloadOrderConfirmation();

      httpMock.expectNone(() => true);
      expect(alerts.error).not.toHaveBeenCalled();
    }));
  });

  it('reloads when the route switches to another order', fakeAsync(() => {
    openWith(order());

    harness.navigateByUrl('/customer/orders/43');
    tick();
    httpMock.expectOne(`${ORDERS_URL}/43`).flush(order({ id: 43, orderNumber: 'ORD-2026-0043' }));
    harness.detectChanges();

    expect(text('.section-header__title')).toBe('Order ID: #43');
  }));

  it('renders no order when the request fails', fakeAsync(() => {
    spyOn(console, 'error'); // the failure is logged
    open('/customer/orders/42').flush({ detail: 'Not Found' }, { status: 404, statusText: 'Not Found' });
    harness.detectChanges();

    expect(el.querySelector('.order-detail-page')).toBeNull();
    expect((harness.routeDebugElement!.componentInstance as OrderDetailComponent).isLoading()).toBeFalse();
    expect(text('ui-error-state .ui-empty-state__title')).toBe('Order not found');

    spyOn(router, 'navigate').and.resolveTo(true);
    el.querySelector<HTMLButtonElement>('ui-error-state .ui-empty-state__action')!.click();
    expect(router.navigate).toHaveBeenCalledWith(['/customer/orders']);
  }));

  it('says that loading failed on a server error and loads the order again on Retry', fakeAsync(() => {
    spyOn(console, 'error'); // the failure is logged
    open('/customer/orders/42').flush('fail', { status: 500, statusText: 'Server Error' });
    harness.detectChanges();

    expect(text('ui-error-state .ui-empty-state__title')).toBe('Could not load the order');

    el.querySelector<HTMLButtonElement>('ui-error-state .ui-empty-state__action')!.click();
    httpMock.expectOne(`${ORDERS_URL}/42`).flush(order());
    harness.detectChanges();

    expect(el.querySelector('ui-error-state')).toBeNull();
    expect(text('.section-header__title')).toBe('Order ID: #42');
  }));
});
