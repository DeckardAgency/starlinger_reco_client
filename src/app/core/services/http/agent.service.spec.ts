import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { AgentService, ManagedClientsCollection } from './agent.service';

const url = `${environment.apiBaseUrl}${environment.apiPath}/agent/managed-clients`;

describe('AgentService', () => {
  let service: AgentService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AgentService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches the managed clients as JSON-LD and emits the collection unchanged', () => {
    const collection: ManagedClientsCollection = {
      totalItems: 2,
      member: [
        { id: 1, name: 'Alpha', code: 'A1', isActive: true, isArchived: false, purchaseLimit: '1000.00', amountSpent: '250.00' },
        { id: 2, name: 'Beta', code: 'B2', isActive: false, isArchived: false, hasActiveDeliveryAddress: false },
      ],
    };
    let result: ManagedClientsCollection | undefined;

    service.getManagedClients().subscribe(r => (result = r));

    const req = httpMock.expectOne(url);
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Accept')).toBe('application/ld+json');
    expect(req.request.params.keys()).toEqual([]);
    req.flush(collection);

    expect(result).toEqual(collection);
  });

  it('propagates a failed request to the caller', () => {
    let error: HttpErrorResponse | undefined;

    service.getManagedClients().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
    httpMock.expectOne(url).flush(null, { status: 403, statusText: 'Forbidden' });

    expect(error?.status).toBe(403);
  });
});
