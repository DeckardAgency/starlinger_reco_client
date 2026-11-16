import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { LoggerService } from '@core/services/logger.service';
import { DashboardOrder, DashboardService } from './dashboard.service';

const ordersUrl = `${environment.apiBaseUrl}${environment.apiPath}/orders`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function dashboardOrder(id: string): DashboardOrder {
  return { id, orderNumber: `ORD-${id}`, status: 'new', createdAt: '2026-01-01T00:00:00+00:00', totalAmount: 5 };
}

describe('DashboardService', () => {
  let service: DashboardService;
  let httpMock: HttpTestingController;
  let loggerSpy: jasmine.SpyObj<LoggerService>;

  function setup(clientInfo: { name: string; code: string } | null = null): void {
    const authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getClientInfo']);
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
    service = TestBed.inject(DashboardService);
    httpMock = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    httpMock.verify();
  });

  describe('getRecentOrders', () => {
    it('requests the five newest submitted orders by default', () => {
      setup();

      service.getRecentOrders().subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({
        itemsPerPage: ['5'],
        'order[createdAt]': ['desc'],
        isDraft: ['false'],
      });
      req.flush({ member: [], totalItems: 0 });
    });

    it('uses the requested limit and scopes the list to the client of the signed-in user', () => {
      setup({ name: 'Acme', code: 'ACME' });

      service.getRecentOrders(10).subscribe();

      const req = httpMock.expectOne(r => r.url === ordersUrl);
      expect(paramsOf(req)).toEqual({
        itemsPerPage: ['10'],
        'order[createdAt]': ['desc'],
        isDraft: ['false'],
        'user.client.code': ['ACME'],
      });
      req.flush({ member: [], totalItems: 0 });
    });

    it('emits the members of the response', () => {
      setup();
      let result: DashboardOrder[] | undefined;

      service.getRecentOrders().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ordersUrl).flush({ member: [dashboardOrder('1'), dashboardOrder('2')], totalItems: 2 });

      expect(result).toEqual([dashboardOrder('1'), dashboardOrder('2')]);
    });

    it('emits an empty list when the response has no members', () => {
      setup();
      let result: DashboardOrder[] | undefined;

      service.getRecentOrders().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ordersUrl).flush({});

      expect(result).toEqual([]);
    });

    it('logs a failed request and emits an empty list instead of an error', () => {
      setup();
      let result: DashboardOrder[] | undefined;
      let failed = false;

      service.getRecentOrders().subscribe({ next: r => (result = r), error: () => (failed = true) });
      httpMock.expectOne(r => r.url === ordersUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(failed).toBeFalse();
      expect(result).toEqual([]);
      expect(loggerSpy.error).toHaveBeenCalledWith('Error fetching recent orders:', jasmine.any(HttpErrorResponse));
    });
  });
});
