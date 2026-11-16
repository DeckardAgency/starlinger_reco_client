import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { DeliveryTypesCollection } from '@core/models/delivery-type.model';
import { DeliveryTypeService } from './delivery-type.service';

const url = `${environment.apiBaseUrl}${environment.apiPath}/delivery_types`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function collection(...names: string[]): DeliveryTypesCollection {
  return {
    totalItems: names.length,
    member: names.map((name, index) => ({ id: index + 1, name })),
  } as unknown as DeliveryTypesCollection;
}

describe('DeliveryTypeService', () => {
  let service: DeliveryTypeService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(DeliveryTypeService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('requests the first page with 100 items as JSON-LD by default and emits the collection unchanged', () => {
    let result: DeliveryTypesCollection | undefined;

    service.getDeliveryTypes().subscribe(r => (result = r));

    const req = httpMock.expectOne(r => r.url === url);
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Accept')).toBe('application/ld+json');
    expect(paramsOf(req)).toEqual({ page: ['1'], itemsPerPage: ['100'] });
    req.flush(collection('First', 'Second'));

    expect(result).toEqual(collection('First', 'Second'));
  });

  it('serves repeated default calls from one request, also after it has completed', () => {
    const results: DeliveryTypesCollection[] = [];

    service.getDeliveryTypes().subscribe(r => results.push(r));
    service.getDeliveryTypes().subscribe(r => results.push(r));
    httpMock.expectOne(r => r.url === url).flush(collection('First'));
    service.getDeliveryTypes().subscribe(r => results.push(r));

    httpMock.expectNone(r => r.url === url);
    expect(results).toEqual([collection('First'), collection('First'), collection('First')]);
  });

  it('sends a request for every call with custom paging and does not cache it', () => {
    service.getDeliveryTypes(2, 10).subscribe();
    service.getDeliveryTypes(2, 10).subscribe();

    const requests = httpMock.match(r => r.url === url);
    expect(requests.length).toBe(2);
    expect(paramsOf(requests[0])).toEqual({ page: ['2'], itemsPerPage: ['10'] });
    requests.forEach(req => req.flush(collection()));
  });

  it('propagates a failed default call and retries on the next call instead of caching the failure', () => {
    let error: HttpErrorResponse | undefined;
    let result: DeliveryTypesCollection | undefined;

    service.getDeliveryTypes().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
    httpMock.expectOne(r => r.url === url).flush(null, { status: 503, statusText: 'Service Unavailable' });
    expect(error?.status).toBe(503);

    service.getDeliveryTypes().subscribe(r => (result = r));
    httpMock.expectOne(r => r.url === url).flush(collection('First'));

    expect(result).toEqual(collection('First'));
  });
});
