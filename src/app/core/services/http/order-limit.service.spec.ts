import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LoggerService } from '@core/services/logger.service';
import { OrderLimitService } from './order-limit.service';

const url = `${environment.apiBaseUrl}${environment.apiPath}/order-limits`;

describe('OrderLimitService', () => {
  let service: OrderLimitService;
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
    service = TestBed.inject(OrderLimitService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('knows nothing was ordered before anything is loaded', () => {
    expect(service.ordered(1)).toBe(0);
  });

  it('loads what the own company ordered in the window', () => {
    service.load();
    const req = httpMock.expectOne(r => r.url === url);
    expect(req.request.params.has('clientId')).toBeFalse();
    req.flush({ windowDays: 14, ordered: { '1': 2, '5': 1 } });

    expect(service.ordered(1)).toBe(2);
    expect(service.ordered(5)).toBe(1);
    expect(service.ordered(9)).toBe(0);
  });

  it('keeps an agent customer apart from the own company', () => {
    service.load(7);
    const req = httpMock.expectOne(r => r.url === url);
    expect(req.request.params.get('clientId')).toBe('7');
    req.flush({ windowDays: 14, ordered: { '1': 1 } });

    expect(service.ordered(1, 7)).toBe(1);
    expect(service.ordered(1)).toBe(0);
  });

  it('reloads every company it knows', () => {
    service.load();
    httpMock.expectOne(r => r.url === url && !r.params.has('clientId')).flush({ windowDays: 14, ordered: {} });
    service.load(7);
    httpMock.expectOne(r => r.url === url && r.params.get('clientId') === '7').flush({ windowDays: 14, ordered: {} });

    service.refresh();

    httpMock.expectOne(r => r.url === url && !r.params.has('clientId')).flush({ windowDays: 14, ordered: { '1': 1 } });
    httpMock.expectOne(r => r.url === url && r.params.get('clientId') === '7').flush({ windowDays: 14, ordered: { '1': 2 } });
    expect(service.ordered(1)).toBe(1);
    expect(service.ordered(1, 7)).toBe(2);
  });

  it('logs a failure and leaves the cap at the plain limit', () => {
    service.load();
    httpMock.expectOne(r => r.url === url).flush('boom', { status: 500, statusText: 'Server Error' });

    expect(service.ordered(1)).toBe(0);
    expect(loggerSpy.error).toHaveBeenCalled();
  });

  it('loads a company once when asked to make sure its quantities are known', () => {
    let done = 0;
    service.ensureLoaded(7).subscribe(() => done++);
    httpMock.expectOne(r => r.url === url && r.params.get('clientId') === '7').flush({ windowDays: 14, ordered: { '1': 3 } });
    expect(done).toBe(1);
    expect(service.ordered(1, 7)).toBe(3);

    service.ensureLoaded(7).subscribe(() => done++);
    httpMock.expectNone(r => r.url === url);
    expect(done).toBe(2);
  });

  it('lets the caller go on when the quantities cannot be loaded', () => {
    let done = 0;
    service.ensureLoaded().subscribe(() => done++);
    httpMock.expectOne(r => r.url === url).flush('boom', { status: 500, statusText: 'Server Error' });

    expect(done).toBe(1);
    expect(loggerSpy.error).toHaveBeenCalled();
  });

  it('forgets everything when the session ends', () => {
    service.load();
    httpMock.expectOne(r => r.url === url).flush({ windowDays: 14, ordered: { '1': 2 } });

    service.clear();

    expect(service.ordered(1)).toBe(0);
  });
});
