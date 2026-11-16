import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { Client, ClientDetail, UpdateClientDto } from '@models/client.model';
import { ClientService } from './client.service';

const clientsUrl = `${environment.apiBaseUrl}${environment.apiPath}/clients`;

function client(id: number, code: string): Client {
  return { id, code, name: `Client ${code}` } as unknown as Client;
}

describe('ClientService', () => {
  let service: ClientService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ClientService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getClient', () => {
    it('fetches a single client by id', () => {
      const detail = { id: 5, code: 'ACME', name: 'Acme' } as unknown as ClientDetail;
      let result: ClientDetail | undefined;

      service.getClient('5').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${clientsUrl}/5`);
      expect(req.request.method).toBe('GET');
      req.flush(detail);

      expect(result).toEqual(detail);
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getClient('5').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${clientsUrl}/5`).flush(null, { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });

  describe('getClientByCode', () => {
    it('filters the collection by code and emits the first match', () => {
      let result: Client | null | undefined;

      service.getClientByCode('ACME').subscribe(r => (result = r));

      const req = httpMock.expectOne(r => r.url === clientsUrl);
      expect(req.request.method).toBe('GET');
      expect(req.request.params.keys()).toEqual(['code']);
      expect(req.request.params.get('code')).toBe('ACME');
      req.flush({ member: [client(1, 'ACME'), client(2, 'ACME-2')], totalItems: 2 });

      expect(result).toEqual(client(1, 'ACME'));
    });

    it('emits null when no client matches', () => {
      let result: Client | null | undefined;

      service.getClientByCode('NOPE').subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === clientsUrl).flush({ member: [], totalItems: 0 });

      expect(result).toBeNull();
    });

    it('emits null when the response has no member list', () => {
      let result: Client | null | undefined;

      service.getClientByCode('NOPE').subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === clientsUrl).flush({});

      expect(result).toBeNull();
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getClientByCode('ACME').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(r => r.url === clientsUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(error?.status).toBe(500);
    });
  });

  describe('updateClient', () => {
    const changes = { name: 'Acme Ltd', phoneNumber: '+43 1 234' } as unknown as UpdateClientDto;

    it('patches the client as a merge patch and emits the updated client', () => {
      let result: Client | undefined;

      service.updateClient('5', changes).subscribe(r => (result = r));

      const req = httpMock.expectOne(`${clientsUrl}/5`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual(changes);
      req.flush(client(5, 'ACME'));

      expect(result).toEqual(client(5, 'ACME'));
    });

    it('propagates a validation error with its body', () => {
      let error: HttpErrorResponse | undefined;

      service.updateClient('5', changes).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${clientsUrl}/5`).flush(
        { detail: 'name: This value should not be blank.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );

      expect(error?.status).toBe(422);
      expect(error?.error).toEqual({ detail: 'name: This value should not be blank.' });
    });
  });
});
