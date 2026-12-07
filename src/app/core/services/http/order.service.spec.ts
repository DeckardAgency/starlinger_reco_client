import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { LoggerService } from '@core/services/logger.service';
import { CheckoutPayload, CheckoutResponse, Order, TransformedOrdersResponse } from '@models/order.model';
import { OrderService } from './order.service';

const ordersUrl = `${environment.apiBaseUrl}${environment.apiPath}/orders`;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function order(id: number, overrides: Partial<Order> = {}): Order {
  return { id, orderNumber: `ORD-${id}`, status: 'new', totalAmount: 10, ...overrides } as Order;
}

/** All query parameters of a request as a plain object (every value as a list). */
function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

describe('OrderService', () => {
  let service: OrderService;
  let httpMock: HttpTestingController;
  let authSpy: jasmine.SpyObj<AuthService>;
  let loggerSpy: jasmine.SpyObj<LoggerService>;

  function setup(clientInfo: { name: string; code: string } | null = null): void {
    authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getClientInfo']);
    authSpy.getClientInfo.and.returnValue(clientInfo);
    loggerSpy = jasmine.createSpyObj<LoggerService>('LoggerService', ['error']);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: authSpy },
        { provide: LoggerService, useValue: loggerSpy },
      ],
    });
    service = TestBed.inject(OrderService);
    httpMock = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    httpMock.verify();
  });

  describe('getOrders', () => {
    it('requests the first page without filters when called without arguments', () => {
      setup();

      service.getOrders().subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('scopes the list to the client of the signed-in user', () => {
      setup({ name: 'Acme', code: 'ACME' });

      service.getOrders(2).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({ page: ['2'], 'user.client.code': ['ACME'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends the ordering as order[field]=direction', () => {
      setup();

      service.getOrders(1, 'createdAt', 'desc').subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'], 'order[createdAt]': ['desc'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends no ordering when the direction is missing', () => {
      setup();

      service.getOrders(1, 'createdAt').subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends the search query as orderNumber and passes other search parameters through', () => {
      setup();

      service.getOrders(1, undefined, undefined, { query: 'ORD-7', customerReference: 'PO-1' }).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({
        page: ['1'],
        orderNumber: ['ORD-7'],
        customerReference: ['PO-1'],
      });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends the draft filter for drafts', () => {
      setup();

      service.getOrders(1, undefined, undefined, {}, { isDraft: true }).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'], isDraft: ['true'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends isDraft=false and one status[] entry per status for active orders', () => {
      setup();

      service.getOrders(1, undefined, undefined, {}, { isDraft: false, status: ['new', 'in_process', 'shipped'] }).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({
        page: ['1'],
        isDraft: ['false'],
        'status[]': ['new', 'in_process', 'shipped'],
      });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends no status filter for an empty status list', () => {
      setup();

      service.getOrders(1, undefined, undefined, {}, { status: [] }).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('maps member, totalItems and the pagination view of the response', () => {
      setup();
      let result: TransformedOrdersResponse | undefined;

      service.getOrders(3).subscribe(r => (result = r));

      httpMock.expectOne(r => r.url === ordersUrl).flush({
        member: [order(1), order(2)],
        totalItems: 200,
        view: {
          '@id': '/api/v1/orders?page=3',
          '@type': 'PartialCollectionView',
          first: '/api/v1/orders?page=1',
          last: '/api/v1/orders?isDraft=false&page=7',
          next: '/api/v1/orders?page=4',
          previous: '/api/v1/orders?page=2',
        },
      });

      expect(result).toEqual({
        orders: [order(1), order(2)],
        totalOrders: 200,
        pagination: {
          first: '/api/v1/orders?page=1',
          last: '/api/v1/orders?isDraft=false&page=7',
          next: '/api/v1/orders?page=4',
          previous: '/api/v1/orders?page=2',
        },
        currentPage: 3,
        totalPages: 7,
      });
    });

    it('derives the page count from totalItems (30 per page) when the response has no view', () => {
      setup();
      let result: TransformedOrdersResponse | undefined;

      service.getOrders().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ordersUrl).flush({ member: [order(1)], totalItems: 61 });

      expect(result?.totalPages).toBe(3);
      expect(result?.pagination).toEqual({ first: undefined, last: undefined, next: undefined, previous: undefined });
    });

    it('returns an empty single page when the response has neither member nor totalItems', () => {
      setup();
      let result: TransformedOrdersResponse | undefined;

      service.getOrders().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ordersUrl).flush({});

      expect(result?.orders).toEqual([]);
      expect(result?.totalOrders).toBe(0);
      expect(result?.totalPages).toBe(1);
    });

    it('sends the requested page size', () => {
      setup();

      service.getOrders(1, undefined, undefined, {}, { itemsPerPage: 100 }).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'], itemsPerPage: ['100'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('logs a failed request and propagates the error so the page can tell failure from empty', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.getOrders(4).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(r => r.url === ordersUrl).flush('boom', { status: 500, statusText: 'Server Error' });

      expect(error?.status).toBe(500);
      expect(loggerSpy.error).toHaveBeenCalledWith('Error loading orders:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('getAllOrders', () => {
    const nextView = (page: number) => ({
      '@id': `/api/v1/orders?page=${page}`,
      '@type': 'PartialCollectionView',
      next: `/api/v1/orders?page=${page + 1}`,
    });

    it('follows the next link until the collection is exhausted and joins the pages', () => {
      setup();
      let result: Order[] | undefined;

      service.getAllOrders({ isDraft: false }).subscribe(r => (result = r));

      const first = httpMock.expectOne(r => r.url === ordersUrl && r.params.get('page') === '1');
      expect(paramsOf(first)).toEqual({ page: ['1'], itemsPerPage: ['100'], isDraft: ['false'] });
      first.flush({ member: [order(1), order(2)], totalItems: 5, view: nextView(1) });
      httpMock.expectOne(r => r.url === ordersUrl && r.params.get('page') === '2')
        .flush({ member: [order(3), order(4)], totalItems: 5, view: nextView(2) });
      expect(result).toBeUndefined();
      const last = httpMock.expectOne(r => r.url === ordersUrl && r.params.get('page') === '3');
      expect(last.request.params.get('isDraft')).toBe('false');
      last.flush({ member: [order(5)], totalItems: 5 });

      expect(result).toEqual([order(1), order(2), order(3), order(4), order(5)]);
    });

    it('sends no draft filter unless one is given', () => {
      setup();

      service.getAllOrders().subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(req.request.params.has('isDraft')).toBeFalse();
      req.flush({ member: [], totalItems: 0 });
    });

    it('stops on an empty page even when it still advertises a next page', () => {
      setup();
      let result: Order[] | undefined;

      service.getAllOrders().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ordersUrl).flush({ member: [], totalItems: 0, view: nextView(1) });

      expect(result).toEqual([]);
    });

    it('fails as a whole when a later page fails', () => {
      setup();
      let error: HttpErrorResponse | undefined;
      let result: Order[] | undefined;

      service.getAllOrders().subscribe({ next: r => (result = r), error: e => (error = e) });
      httpMock.expectOne(r => r.url === ordersUrl && r.params.get('page') === '1')
        .flush({ member: [order(1)], totalItems: 2, view: nextView(1) });
      httpMock.expectOne(r => r.url === ordersUrl && r.params.get('page') === '2')
        .flush('boom', { status: 502, statusText: 'Bad Gateway' });

      expect(result).toBeUndefined();
      expect(error?.status).toBe(502);
    });
  });

  describe('getOrder', () => {
    it('fetches a single order by id', () => {
      setup();
      let result: Order | undefined;

      service.getOrder('42').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${ordersUrl}/42`);
      expect(req.request.method).toBe('GET');
      req.flush(order(42));
      expect(result).toEqual(order(42));
    });

    it('propagates a failed request to the caller', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.getOrder('42').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${ordersUrl}/42`).flush(null, { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });

  describe('createOrder', () => {
    const orderData = {
      notes: 'Urgent',
      customerReference: 'PO-123',
      isDraft: false,
      items: [
        { product: '/api/v1/products/5', quantity: 2 },
        { product: '/api/v1/products/9', quantity: 1 },
      ],
      shippingAddressId: 11,
      billingAddressId: 12,
    };

    it('posts the order payload unchanged as JSON-LD and emits the created order', () => {
      setup();
      let result: Order | undefined;

      service.createOrder(orderData).subscribe(r => (result = r));

      const req = httpMock.expectOne(ordersUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual(orderData);
      req.flush(order(77, { orderNumber: 'ORD-77' }));

      expect(result).toEqual(order(77, { orderNumber: 'ORD-77' }));
    });

    it('posts a draft with the draft flag the caller sets', () => {
      setup();
      const draft = { ...orderData, isDraft: true };

      service.createOrder(draft).subscribe();

      const req = httpMock.expectOne(ordersUrl);
      expect(req.request.body).toEqual(draft);
      expect(req.request.body.isDraft).toBeTrue();
      req.flush(order(78, { isDraft: true, status: 'draft' }));
    });

    it('logs a rejected order and propagates the error response with its body', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.createOrder(orderData).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(ordersUrl).flush(
        { detail: 'Purchase limit exceeded' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );

      expect(error?.status).toBe(422);
      expect(error?.error).toEqual({ detail: 'Purchase limit exceeded' });
      expect(loggerSpy.error).toHaveBeenCalledWith('Error creating order:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('checkout', () => {
    const payload: CheckoutPayload = {
      isDraft: false,
      customerReference: 'PO-9',
      notes: null,
      paymentType: '/api/v1/payment_types/1',
      deliveryType: '/api/v1/delivery_types/2',
      groups: [
        {
          onBehalfOfClient: '/api/v1/clients/3',
          shippingAddressId: 31,
          billingAddressId: 32,
          items: [{ product: '/api/v1/products/5', quantity: 4 }],
        },
        {
          onBehalfOfClient: null,
          shippingAddressId: null,
          billingAddressId: null,
          items: [{ product: '/api/v1/products/6', quantity: 1 }],
        },
      ],
    };

    it('posts the batch payload unchanged to the checkout endpoint and emits the created orders', () => {
      setup();
      const response: CheckoutResponse = { checkoutReference: 'CHK-1', orders: [order(1), order(2)] };
      let result: CheckoutResponse | undefined;

      service.checkout(payload).subscribe(r => (result = r));

      const req = httpMock.expectOne(`${ordersUrl}/checkout`);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual(payload);
      req.flush(response);

      expect(result).toEqual(response);
    });

    it('logs a rejected batch and propagates the error response', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.checkout(payload).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${ordersUrl}/checkout`).flush(
        { detail: 'Client 3 has no active delivery address' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );

      expect(error?.status).toBe(422);
      expect(error?.error).toEqual({ detail: 'Client 3 has no active delivery address' });
      expect(loggerSpy.error).toHaveBeenCalledWith('Error during checkout:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('updateOrder', () => {
    it('patches the order as a merge patch and emits the updated order', () => {
      setup();
      let result: Order | undefined;

      service.updateOrder('15', { notes: 'Changed' }).subscribe(r => (result = r));

      const req = httpMock.expectOne(`${ordersUrl}/15`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual({ notes: 'Changed' });
      req.flush(order(15, { notes: 'Changed' }));

      expect(result).toEqual(order(15, { notes: 'Changed' }));
    });

    it('archives an order with isArchived=true', () => {
      setup();

      service.updateOrder('15', { isArchived: true }).subscribe();

      const req = httpMock.expectOne(`${ordersUrl}/15`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ isArchived: true });
      req.flush(order(15, { isArchived: true }));
    });

    it('unarchives an order with isArchived=false', () => {
      setup();

      service.updateOrder('15', { isArchived: false }).subscribe();

      const req = httpMock.expectOne(`${ordersUrl}/15`);
      expect(req.request.body).toEqual({ isArchived: false });
      req.flush(order(15, { isArchived: false }));
    });

    it('logs a failed update and propagates the error response', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.updateOrder('15', { isArchived: true }).subscribe({
        next: () => fail('expected an error'),
        error: e => (error = e),
      });
      httpMock.expectOne(`${ordersUrl}/15`).flush(null, { status: 403, statusText: 'Forbidden' });

      expect(error?.status).toBe(403);
      expect(loggerSpy.error).toHaveBeenCalledWith('Error updating order:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('deleteOrder', () => {
    it('deletes the order by id', () => {
      setup();
      let completed = false;

      service.deleteOrder('8').subscribe({ complete: () => (completed = true) });

      const req = httpMock.expectOne(`${ordersUrl}/8`);
      expect(req.request.method).toBe('DELETE');
      expect(req.request.body).toBeNull();
      req.flush(null, { status: 204, statusText: 'No Content' });

      expect(completed).toBeTrue();
    });

    it('propagates a failed delete to the caller', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.deleteOrder('8').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${ordersUrl}/8`).flush(null, { status: 403, statusText: 'Forbidden' });

      expect(error?.status).toBe(403);
    });
  });

  describe('exportOrdersToExcel', () => {
    const exportUrl = `${ordersUrl}/export/excel`;

    it('requests the spreadsheet as a blob without pagination', () => {
      setup();
      const file = new Blob(['xlsx'], { type: XLSX_MIME });
      let result: Blob | undefined;

      service.exportOrdersToExcel().subscribe(r => (result = r));

      const req = httpMock.expectOne(r => r.url === exportUrl);
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.headers.get('Accept')).toBe(XLSX_MIME);
      expect(paramsOf(req)).toEqual({});
      req.flush(file);

      expect(result).toBe(file);
    });

    it('applies client scope, ordering, search and filters like the list request', () => {
      setup({ name: 'Acme', code: 'ACME' });

      service.exportOrdersToExcel(
        'totalAmount',
        'asc',
        { query: 'ORD-7', customerReference: 'PO-1' },
        { isDraft: false, status: ['new', 'paid'] }
      ).subscribe();

      const req = httpMock.expectOne(r => r.url === exportUrl);
      expect(paramsOf(req)).toEqual({
        'user.client.code': ['ACME'],
        'order[totalAmount]': ['asc'],
        orderNumber: ['ORD-7'],
        isDraft: ['false'],
        'status[]': ['new', 'paid'],
        customerReference: ['PO-1'],
      });
      req.flush(new Blob(['xlsx']));
    });

    it('sends the draft filter when exporting drafts', () => {
      setup();

      service.exportOrdersToExcel(undefined, undefined, {}, { isDraft: true }).subscribe();

      const req = httpMock.expectOne(r => r.url === exportUrl);
      expect(paramsOf(req)).toEqual({ isDraft: ['true'] });
      req.flush(new Blob(['xlsx']));
    });

    it('sends the archive filter when exporting archived orders', () => {
      setup();
      // Same shape as the filters object the orders page builds for its archive tab.
      const filters: { status?: string[]; isDraft?: boolean; isArchived?: boolean } = { isArchived: true };

      service.exportOrdersToExcel(undefined, undefined, {}, filters).subscribe();

      const req = httpMock.expectOne(r => r.url === exportUrl);
      expect(paramsOf(req)).toEqual({ isArchived: ['true'] });
      req.flush(new Blob(['xlsx']));
    });

    it('logs a failed export and propagates the error', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.exportOrdersToExcel().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(r => r.url === exportUrl).flush(new Blob(['boom']), { status: 500, statusText: 'Server Error' });

      expect(error?.status).toBe(500);
      expect(loggerSpy.error).toHaveBeenCalledWith('Error exporting to Excel:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('exportOrderPdf', () => {
    it('requests the PDF of one order as a blob', () => {
      setup();
      const file = new Blob(['pdf'], { type: 'application/pdf' });
      let result: Blob | undefined;

      service.exportOrderPdf('21').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${ordersUrl}/21/export/pdf`);
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.headers.get('Accept')).toBe('application/pdf');
      req.flush(file);

      expect(result).toBe(file);
    });

    it('propagates a failed PDF export to the caller', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.exportOrderPdf('21').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${ordersUrl}/21/export/pdf`).flush(new Blob(['x']), { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });

  describe('getOrderDocument', () => {
    it('requests one document of an order as a blob', () => {
      setup();
      const file = new Blob(['pdf'], { type: 'application/pdf' });
      let result: Blob | undefined;

      service.getOrderDocument('21', 7).subscribe(r => (result = r));

      const req = httpMock.expectOne(`${ordersUrl}/21/documents/7`);
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.headers.get('Accept')).toBe('application/pdf');
      expect(req.request.params.keys()).toEqual([]);
      req.flush(file);

      expect(result).toBe(file);
    });

    it('propagates a failed document download to the caller', () => {
      setup();
      let error: HttpErrorResponse | undefined;

      service.getOrderDocument('21', 7).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${ordersUrl}/21/documents/7`).flush(new Blob(['x']), { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });
});
