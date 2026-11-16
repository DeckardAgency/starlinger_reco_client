import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LinkedProducts, Product, ProductLinkRelationType, ProductProductLink } from '@core/models';
import { LoggerService, ScopedLogger } from '@services/logger.service';
import { ProductLinkService } from './product-link.service';

const api = `${environment.apiBaseUrl}${environment.apiPath}`;
const linksUrl = `${api}/product_product_links`;
const productsUrl = `${api}/products`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function link(id: number, childProductId: number, relationType: ProductLinkRelationType, ord: number | null): ProductProductLink {
  return { id, parentProductId: 50, childProductId, relationType, ord };
}

function product(id: number): Product {
  return { id, name: `Product ${id}`, partNo: `P-${id}` } as Product;
}

describe('ProductLinkService', () => {
  let service: ProductLinkService;
  let httpMock: HttpTestingController;
  let scopedLoggerSpy: jasmine.SpyObj<ScopedLogger>;

  beforeEach(() => {
    scopedLoggerSpy = jasmine.createSpyObj<ScopedLogger>('ScopedLogger', ['error']);
    const loggerSpy = jasmine.createSpyObj<LoggerService>('LoggerService', ['createLogger']);
    loggerSpy.createLogger.and.returnValue(scopedLoggerSpy);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LoggerService, useValue: loggerSpy },
      ],
    });
    service = TestBed.inject(ProductLinkService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getLinksForParent', () => {
    it('requests the links of the parent ordered by ord in one page of 100', () => {
      service.getLinksForParent(50).subscribe();

      const req = httpMock.expectOne(r => r.url === linksUrl);
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(paramsOf(req)).toEqual({
        parentProductId: ['50'],
        itemsPerPage: ['100'],
        'order[ord]': ['asc'],
      });
      req.flush({ totalItems: 0, member: [] });
    });

    it('emits the links sorted by ord, with a missing ord first', () => {
      let result: ProductProductLink[] | undefined;

      service.getLinksForParent(50).subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === linksUrl).flush({
        totalItems: 3,
        member: [link(1, 11, 'alternative', 2), link(2, 12, 'replacement', null), link(3, 13, 'alternative', 1)],
      });

      expect(result?.map(l => l.id)).toEqual([2, 3, 1]);
    });
  });

  describe('getLinkedProducts', () => {
    it('emits empty lists without fetching products when the parent has no links', () => {
      let result: LinkedProducts<Product> | undefined;

      service.getLinkedProducts(50).subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === linksUrl).flush({ totalItems: 0, member: [] });

      httpMock.expectNone(r => r.url === productsUrl);
      expect(result).toEqual({ alternative: [], replacement: [] });
    });

    it('batch-fetches each linked product once', () => {
      service.getLinkedProducts(50).subscribe();
      httpMock.expectOne(r => r.url === linksUrl).flush({
        totalItems: 3,
        member: [link(1, 11, 'alternative', 1), link(2, 12, 'replacement', 2), link(3, 11, 'replacement', 3)],
      });

      const req = httpMock.expectOne(r => r.url === productsUrl);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({ 'id[]': ['11', '12'], itemsPerPage: ['100'] });
      req.flush({ totalItems: 2, member: [product(11), product(12)] });
    });

    it('groups the fetched products by relation type in link order', () => {
      let result: LinkedProducts<Product> | undefined;

      service.getLinkedProducts(50).subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === linksUrl).flush({
        totalItems: 4,
        member: [
          link(1, 11, 'alternative', 3),
          link(2, 12, 'replacement', 1),
          link(3, 13, 'alternative', 2),
          link(4, 14, 'replacement', 4),
        ],
      });
      // The product collection arrives in a different order than the links.
      httpMock.expectOne(r => r.url === productsUrl).flush({
        totalItems: 4,
        member: [product(14), product(11), product(12), product(13)],
      });

      expect(result).toEqual({
        alternative: [product(13), product(11)],
        replacement: [product(12), product(14)],
      });
    });

    it('leaves out linked products the API does not return', () => {
      let result: LinkedProducts<Product> | undefined;

      service.getLinkedProducts(50).subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === linksUrl).flush({
        totalItems: 2,
        member: [link(1, 11, 'alternative', 1), link(2, 12, 'alternative', 2)],
      });
      httpMock.expectOne(r => r.url === productsUrl).flush({ totalItems: 1, member: [product(12)] });

      expect(result).toEqual({ alternative: [product(12)], replacement: [] });
    });

    it('logs a failed links request and emits empty lists instead of an error', () => {
      let result: LinkedProducts<Product> | undefined;
      let failed = false;

      service.getLinkedProducts(50).subscribe({ next: r => (result = r), error: () => (failed = true) });
      httpMock.expectOne(r => r.url === linksUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(failed).toBeFalse();
      expect(result).toEqual({ alternative: [], replacement: [] });
      expect(scopedLoggerSpy.error).toHaveBeenCalledWith('Failed to load linked products:', jasmine.any(HttpErrorResponse));
    });

    it('logs a failed products request and emits empty lists instead of an error', () => {
      let result: LinkedProducts<Product> | undefined;
      let failed = false;

      service.getLinkedProducts(50).subscribe({ next: r => (result = r), error: () => (failed = true) });
      httpMock.expectOne(r => r.url === linksUrl).flush({ totalItems: 1, member: [link(1, 11, 'alternative', 1)] });
      httpMock.expectOne(r => r.url === productsUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(failed).toBeFalse();
      expect(result).toEqual({ alternative: [], replacement: [] });
      expect(scopedLoggerSpy.error).toHaveBeenCalledWith('Failed to load linked products:', jasmine.any(HttpErrorResponse));
    });
  });
});
