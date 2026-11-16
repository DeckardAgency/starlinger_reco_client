import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LoggerService } from '@core/services/logger.service';
import { ClientAddress } from '@models/client.model';
import { AddressService } from './address.service';

const api = `${environment.apiBaseUrl}${environment.apiPath}`;

function address(id: number, overrides: Partial<ClientAddress> = {}): ClientAddress {
  return {
    id,
    street: `Street ${id}`,
    city: 'Vienna',
    isBilling: false,
    isDelivery: true,
    isActive: true,
    ...overrides,
  } as ClientAddress;
}

describe('AddressService', () => {
  let service: AddressService;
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
    service = TestBed.inject(AddressService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getAddressesByClient', () => {
    it('fetches the addresses of the client and emits the members', () => {
      let result: ClientAddress[] | undefined;

      service.getAddressesByClient(7).subscribe(r => (result = r));

      const req = httpMock.expectOne(`${api}/clients/7/addresses`);
      expect(req.request.method).toBe('GET');
      expect(req.request.params.keys()).toEqual([]);
      req.flush({ member: [address(1), address(2)], totalItems: 2 });

      expect(result).toEqual([address(1), address(2)]);
    });

    it('emits an empty list when the response has no members', () => {
      let result: ClientAddress[] | undefined;

      service.getAddressesByClient(7).subscribe(r => (result = r));
      httpMock.expectOne(`${api}/clients/7/addresses`).flush({ totalItems: 0 });

      expect(result).toEqual([]);
    });

    it('logs a failed request and emits an empty list instead of an error', () => {
      let result: ClientAddress[] | undefined;
      let failed = false;

      service.getAddressesByClient(7).subscribe({ next: r => (result = r), error: () => (failed = true) });
      httpMock.expectOne(`${api}/clients/7/addresses`).flush(null, { status: 403, statusText: 'Forbidden' });

      expect(failed).toBeFalse();
      expect(result).toEqual([]);
      expect(loggerSpy.error).toHaveBeenCalledWith('Error loading addresses:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('formatAddress', () => {
    it('joins street, city and country name', () => {
      const withCountry = address(1, {
        street: 'Sonnenuhrgasse 4',
        city: 'Vienna',
        country: { id: 1, name: 'Austria', code: 'AT' },
      });

      expect(service.formatAddress(withCountry)).toBe('Sonnenuhrgasse 4, Vienna, Austria');
    });

    it('leaves the country out when the address has none', () => {
      expect(service.formatAddress(address(1, { street: 'Main St 1', city: 'Graz' }))).toBe('Main St 1, Graz');
    });
  });
});
