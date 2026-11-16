import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LoggerService, ScopedLogger } from '@services/logger.service';
import { TokenRefreshService } from './token-refresh.service';

const refreshUrl = `${environment.apiBaseUrl}/api/token/refresh`;

describe('TokenRefreshService', () => {
  let service: TokenRefreshService;
  let httpMock: HttpTestingController;
  let loggerSpy: jasmine.SpyObj<LoggerService>;
  let scopedLoggerSpy: jasmine.SpyObj<ScopedLogger>;

  beforeEach(() => {
    scopedLoggerSpy = jasmine.createSpyObj<ScopedLogger>('ScopedLogger', ['error']);
    loggerSpy = jasmine.createSpyObj<LoggerService>('LoggerService', ['createLogger']);
    loggerSpy.createLogger.and.returnValue(scopedLoggerSpy);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LoggerService, useValue: loggerSpy },
      ],
    });
    service = TestBed.inject(TokenRefreshService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('posts an empty body with credentials so the refresh cookie travels, and sends no token itself', () => {
    let emitted = false;

    service.refreshToken().subscribe(() => (emitted = true));

    const req = httpMock.expectOne(refreshUrl);
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBeTrue();
    expect(req.request.body).toEqual({});
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(emitted).toBeTrue();
  });

  it('logs a rejected refresh and propagates the error to the caller', () => {
    let error: HttpErrorResponse | undefined;

    service.refreshToken().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
    httpMock.expectOne(refreshUrl).flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(error?.status).toBe(401);
    expect(loggerSpy.createLogger).toHaveBeenCalledWith('TokenRefreshService');
    expect(scopedLoggerSpy.error).toHaveBeenCalledWith('Error refreshing session', jasmine.any(HttpErrorResponse));
  });
});
