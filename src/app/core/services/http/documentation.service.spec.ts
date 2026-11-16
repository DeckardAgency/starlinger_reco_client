import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LoggerService } from '@core/services/logger.service';
import { Documentation, DocumentationsResponse } from '@models/documentation.model';
import { DocumentationService } from './documentation.service';

const docsUrl = `${environment.apiBaseUrl}${environment.apiPath}/documentations`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function doc(id: number, overrides: Partial<Documentation> = {}): Documentation {
  return {
    id,
    title: `Doc ${id}`,
    slug: `doc-${id}`,
    category: 'manuals',
    sortOrder: id,
    isPublished: true,
    createdAt: '2026-01-01T00:00:00+00:00',
    updatedAt: '2026-01-01T00:00:00+00:00',
    ...overrides,
  };
}

describe('DocumentationService', () => {
  let service: DocumentationService;
  let httpMock: HttpTestingController;
  let loggerSpy: jasmine.SpyObj<LoggerService>;

  beforeEach(() => {
    loggerSpy = jasmine.createSpyObj<LoggerService>('LoggerService', ['error']);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LoggerService, useValue: loggerSpy },
      ],
    });
    service = TestBed.inject(DocumentationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getDocumentations', () => {
    it('requests the first page without filters when called without arguments', () => {
      service.getDocumentations().subscribe();

      const req = httpMock.expectOne(r => r.url === docsUrl);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends the search term as title, the ordering, the category and the published filter', () => {
      service.getDocumentations(2, 'pump', 'sortOrder', 'asc', 'manuals', true).subscribe();

      const req = httpMock.expectOne(r => r.url === docsUrl);
      expect(paramsOf(req)).toEqual({
        page: ['2'],
        title: ['pump'],
        'order[sortOrder]': ['asc'],
        category: ['manuals'],
        isPublished: ['true'],
      });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends isPublished=false when unpublished documents are requested', () => {
      service.getDocumentations(1, undefined, undefined, undefined, undefined, false).subscribe();

      const req = httpMock.expectOne(r => r.url === docsUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'], isPublished: ['false'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends no ordering when the direction is missing', () => {
      service.getDocumentations(1, undefined, 'title').subscribe();

      const req = httpMock.expectOne(r => r.url === docsUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('maps member, totalItems and the pagination view of the response', () => {
      let result: DocumentationsResponse | undefined;

      service.getDocumentations(2).subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === docsUrl).flush({
        member: [doc(1), doc(2)],
        totalItems: 140,
        view: {
          '@id': '/api/v1/documentations?page=2',
          '@type': 'PartialCollectionView',
          first: '/api/v1/documentations?page=1',
          last: '/api/v1/documentations?category=manuals&page=5',
          next: '/api/v1/documentations?page=3',
          previous: '/api/v1/documentations?page=1',
        },
      });

      expect(result).toEqual({
        documentations: [doc(1), doc(2)],
        totalItems: 140,
        pagination: {
          first: '/api/v1/documentations?page=1',
          last: '/api/v1/documentations?category=manuals&page=5',
          next: '/api/v1/documentations?page=3',
          previous: '/api/v1/documentations?page=1',
        },
        currentPage: 2,
        totalPages: 5,
      });
    });

    it('derives the page count from totalItems (30 per page) when the response has no view', () => {
      let result: DocumentationsResponse | undefined;

      service.getDocumentations().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === docsUrl).flush({ member: [doc(1)], totalItems: 31 });

      expect(result?.totalPages).toBe(2);
    });

    it('returns an empty single page when the response has neither member nor totalItems', () => {
      let result: DocumentationsResponse | undefined;

      service.getDocumentations().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === docsUrl).flush({});

      expect(result?.documentations).toEqual([]);
      expect(result?.totalItems).toBe(0);
      expect(result?.totalPages).toBe(1);
    });

    it('logs a failed request and emits an empty page instead of an error', () => {
      let result: DocumentationsResponse | undefined;
      let failed = false;

      service.getDocumentations(3).subscribe({ next: r => (result = r), error: () => (failed = true) });
      httpMock.expectOne(r => r.url === docsUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(failed).toBeFalse();
      expect(result).toEqual({ documentations: [], totalItems: 0, pagination: {}, currentPage: 3, totalPages: 1 });
      expect(loggerSpy.error).toHaveBeenCalledWith('API error:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('getDocumentation', () => {
    it('fetches a single document by id', () => {
      let result: Documentation | undefined;

      service.getDocumentation('8').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${docsUrl}/8`);
      expect(req.request.method).toBe('GET');
      req.flush(doc(8, { content: '<p>Text</p>' }));

      expect(result).toEqual(doc(8, { content: '<p>Text</p>' }));
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getDocumentation('8').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${docsUrl}/8`).flush(null, { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });
});
