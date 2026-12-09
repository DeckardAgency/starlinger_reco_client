import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { Product, ProductsCollection } from '@core/models';
import { ProductService } from './product.service';

const productsUrl = `${environment.apiBaseUrl}${environment.apiPath}/products`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function product(id: number): Product {
  return { id, name: `Product ${id}`, partNo: `P-${id}` } as Product;
}

function collection(...ids: number[]): ProductsCollection {
  return { totalItems: ids.length, member: ids.map(product) } as ProductsCollection;
}

describe('ProductService', () => {
  let service: ProductService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ProductService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getProducts', () => {
    it('requests the first page with 30 items as JSON-LD by default and emits the collection unchanged', () => {
      let result: ProductsCollection | undefined;

      service.getProducts().subscribe(r => (result = r));

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(paramsOf(req)).toEqual({ page: ['1'], itemsPerPage: ['30'] });
      req.flush(collection(1, 2));

      expect(result).toEqual(collection(1, 2));
    });

    it('sends the requested page, page size and search term', () => {
      service.getProducts(3, 12, 'gear box').subscribe();

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(paramsOf(req)).toEqual({ page: ['3'], itemsPerPage: ['12'], search: ['gear box'] });
      req.flush(collection());
    });

    it('sends no search parameter for an empty search term', () => {
      service.getProducts(1, 30, '').subscribe();

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'], itemsPerPage: ['30'] });
      req.flush(collection());
    });

    it('sends the order of the chosen sort, ending on the id', () => {
      const orders: Record<string, Record<string, string[]>> = {};
      for (const sort of ['latest', 'oldest', 'price-asc', 'price-desc'] as const) {
        service.getProducts(1, 30, undefined, { sort }).subscribe();
        const req = httpMock.expectOne(r => r.url === productsUrl);
        orders[sort] = Object.fromEntries(Object.entries(paramsOf(req)).filter(([key]) => key.startsWith('order[')));
        req.flush(collection());
      }

      expect(orders).toEqual({
        latest: {},
        oldest: { 'order[inStock]': ['desc'], 'order[createdAt]': ['asc'], 'order[id]': ['asc'] },
        'price-asc': { 'order[price]': ['asc'], 'order[id]': ['asc'] },
        'price-desc': { 'order[price]': ['desc'], 'order[id]': ['desc'] }
      });
    });

    it('sends each product group to filter by', () => {
      service.getProducts(2, 30, 'knife', { productGroupIds: [3, '4'] }).subscribe();

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(paramsOf(req)).toEqual({ page: ['2'], itemsPerPage: ['30'], search: ['knife'], 'productGroupId[]': ['3', '4'] });
      req.flush(collection());
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getProducts().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(r => r.url === productsUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(error?.status).toBe(500);
    });
  });

  describe('getProductById', () => {
    it('fetches a single product as JSON-LD', () => {
      let result: Product | undefined;

      service.getProductById('17').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${productsUrl}/17`);
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      req.flush(product(17));

      expect(result).toEqual(product(17));
    });

    it('propagates a missing product as an error', () => {
      let error: HttpErrorResponse | undefined;

      service.getProductById('17').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${productsUrl}/17`).flush(null, { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });

  describe('getProductsByIds', () => {
    it('sends one id[] entry per id in a single page of 100', () => {
      let result: ProductsCollection | undefined;

      service.getProductsByIds([4, 9, 15]).subscribe(r => (result = r));

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({ 'id[]': ['4', '9', '15'], itemsPerPage: ['100'] });
      req.flush(collection(4, 9, 15));

      expect(result).toEqual(collection(4, 9, 15));
    });

    it('prices the batch for the managed client it is asked for', () => {
      service.getProductsByIds([4], 21).subscribe();

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(paramsOf(req)).toEqual({ 'id[]': ['4'], itemsPerPage: ['100'], forClient: ['21'] });
      req.flush(collection(4));
    });
  });
});
