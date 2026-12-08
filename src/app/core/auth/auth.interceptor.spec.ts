import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { LoggerService } from '@services/logger.service';
import { environment } from '@env/environment';
import { AuthInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { TokenRefreshService } from '@services/http/token-refresh.service';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';

describe('AuthInterceptor (cookie auth)', () => {
  let httpMock: HttpTestingController;
  let httpClient: HttpClient;
  let authService: jasmine.SpyObj<AuthService>;
  let tokenRefreshService: jasmine.SpyObj<TokenRefreshService>;
  let router: { navigate: jasmine.Spy; url: string };

  beforeEach(() => {
    const authServiceSpy = jasmine.createSpyObj('AuthService', ['logout', 'isAuthenticated']);
    // Default: a signed-in user (cached profile), whose 401s are worth a refresh.
    authServiceSpy.isAuthenticated.and.returnValue(true);
    const tokenRefreshServiceSpy = jasmine.createSpyObj('TokenRefreshService', ['refreshToken']);
    // The interceptor reads router.url to decide whether to redirect; default to a protected page.
    const routerSpy = { navigate: jasmine.createSpy('navigate'), url: '/customer/orders' };

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthService, useValue: authServiceSpy },
        { provide: TokenRefreshService, useValue: tokenRefreshServiceSpy },
        { provide: Router, useValue: routerSpy }
      ]
    });

    httpMock = TestBed.inject(HttpTestingController);
    httpClient = TestBed.inject(HttpClient);
    authService = TestBed.inject(AuthService) as jasmine.SpyObj<AuthService>;
    tokenRefreshService = TestBed.inject(TokenRefreshService) as jasmine.SpyObj<TokenRefreshService>;
    router = routerSpy;
  });

  afterEach(() => httpMock.verify());

  it('sends requests with credentials and no Authorization header', () => {
    httpClient.get('/api/test').subscribe();
    const req = httpMock.expectOne('/api/test');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('passes auth endpoints through (still credentialed, no refresh loop)', () => {
    httpClient.post('/api/login_check', {}).subscribe();
    const req = httpMock.expectOne('/api/login_check');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({}, { status: 204, statusText: 'No Content' });
  });

  it('on 401 attempts a cookie refresh and replays the request', (done) => {
    tokenRefreshService.refreshToken.and.returnValue(of({}));

    httpClient.get('/api/protected').subscribe({
      next: data => {
        expect(data).toEqual({ ok: true });
        expect(tokenRefreshService.refreshToken).toHaveBeenCalled();
        done();
      },
      error: () => fail('should not error')
    });

    httpMock.expectOne('/api/protected').flush({}, { status: 401, statusText: 'Unauthorized' });
    // Replayed request (no token header: auth is via the rotated cookie)
    const retry = httpMock.expectOne('/api/protected');
    expect(retry.request.withCredentials).toBe(true);
    expect(retry.request.headers.has('Authorization')).toBe(false);
    retry.flush({ ok: true });
  });

  it('on refresh failure on a protected page logs out and redirects to /login', (done) => {
    tokenRefreshService.refreshToken.and.returnValue(throwError(() => new Error('refresh failed')));

    httpClient.get('/api/protected').subscribe({
      next: () => fail('should not succeed'),
      error: () => {
        expect(authService.logout).toHaveBeenCalled();
        expect(router.navigate).toHaveBeenCalledWith(['/login']);
        done();
      }
    });

    httpMock.expectOne('/api/protected').flush({}, { status: 401, statusText: 'Unauthorized' });
  });

  ['/login', '/forgot-password', '/reset-password?token=abc', '/register?token=abc', '/no-client'].forEach(url => {
    it(`on refresh failure on the public page ${url} logs out but does not redirect`, (done) => {
      router.url = url;
      tokenRefreshService.refreshToken.and.returnValue(throwError(() => new Error('refresh failed')));

      httpClient.get('/api/me').subscribe({
        next: () => fail('should not succeed'),
        error: () => {
          expect(authService.logout).toHaveBeenCalled();
          expect(router.navigate).not.toHaveBeenCalled();
          done();
        }
      });

      httpMock.expectOne('/api/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    });
  });

  describe('session check of a visitor without a cached profile', () => {
    beforeEach(() => authService.isAuthenticated.and.returnValue(false));

    it('passes the 401 of /api/me through without a refresh, a logout or a redirect', () => {
      let status: number | undefined;

      httpClient.get(`${environment.apiBaseUrl}/api/me`).subscribe({ next: () => fail('should not succeed'), error: e => (status = e.status) });
      const req = httpMock.expectOne(`${environment.apiBaseUrl}/api/me`);
      expect(req.request.withCredentials).toBeTrue();
      req.flush({ message: 'Not authenticated' }, { status: 401, statusText: 'Unauthorized' });

      expect(status).toBe(401);
      expect(tokenRefreshService.refreshToken).not.toHaveBeenCalled();
      expect(authService.logout).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('still refreshes on a 401 of any other request', () => {
      tokenRefreshService.refreshToken.and.returnValue(of({}));

      httpClient.get('/api/protected').subscribe();
      httpMock.expectOne('/api/protected').flush({}, { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne('/api/protected').flush({ ok: true });

      expect(tokenRefreshService.refreshToken).toHaveBeenCalledTimes(1);
    });
  });

  it('refreshes on a 401 of /api/me for a user with a cached profile', () => {
    tokenRefreshService.refreshToken.and.returnValue(of({}));
    let body: unknown;

    httpClient.get('/api/me').subscribe(r => (body = r));
    httpMock.expectOne('/api/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    httpMock.expectOne('/api/me').flush({ id: 1 });

    expect(tokenRefreshService.refreshToken).toHaveBeenCalledTimes(1);
    expect(body).toEqual({ id: 1 });
  });

  it('passes non-401 errors through without logout', (done) => {
    httpClient.get('/api/server-error').subscribe({
      next: () => fail('should not succeed'),
      error: error => {
        expect(error.status).toBe(500);
        expect(authService.logout).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        done();
      }
    });

    httpMock.expectOne('/api/server-error').flush({}, { status: 500, statusText: 'Server Error' });
  });

  it('passes successful requests through', (done) => {
    httpClient.get('/api/data').subscribe({
      next: data => { expect(data).toEqual({ id: 1 }); done(); },
      error: () => fail('should not error')
    });
    httpMock.expectOne('/api/data').flush({ id: 1 });
  });
});

describe('AuthInterceptor (token refresh against the real refresh endpoint)', () => {
  const refreshUrl = `${environment.apiBaseUrl}/api/token/refresh`;
  let httpMock: HttpTestingController;
  let http: HttpClient;
  let logout: jasmine.Spy;
  let router: { navigate: jasmine.Spy; url: string };

  beforeEach(() => {
    logout = jasmine.createSpy('logout');
    router = { navigate: jasmine.createSpy('navigate'), url: '/customer/shop/products' };
    const loggerSpy = jasmine.createSpyObj('LoggerService', ['createLogger']);
    loggerSpy.createLogger.and.returnValue({ debug() {}, info() {}, warn() {}, error() {} });

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthService, useValue: { logout } },
        { provide: LoggerService, useValue: loggerSpy },
        { provide: Router, useValue: router }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    http = TestBed.inject(HttpClient);
  });

  afterEach(() => httpMock.verify());

  const unauthorized = { status: 401, statusText: 'Unauthorized' };

  it('refreshes with a credentialed POST and replays the original request unchanged', () => {
    let result: unknown;
    http.post('/api/v1/orders', { items: [1] }, { params: { draft: '1' } }).subscribe(body => (result = body));

    httpMock.expectOne(r => r.url === '/api/v1/orders').flush({}, unauthorized);
    const refresh = httpMock.expectOne(refreshUrl);
    expect(refresh.request.method).toBe('POST');
    expect(refresh.request.withCredentials).toBeTrue();
    refresh.flush(null, { status: 204, statusText: 'No Content' });

    const replay = httpMock.expectOne(r => r.url === '/api/v1/orders');
    expect(replay.request.method).toBe('POST');
    expect(replay.request.body).toEqual({ items: [1] });
    expect(replay.request.params.get('draft')).toBe('1');
    expect(replay.request.withCredentials).toBeTrue();
    replay.flush({ id: 9 });

    expect(result).toEqual({ id: 9 });
    expect(logout).not.toHaveBeenCalled();
  });

  it('concurrent 401s share one refresh and are all replayed', () => {
    const results: Record<string, unknown> = {};
    for (const name of ['a', 'b', 'c']) {
      http.get(`/api/v1/${name}`).subscribe(body => (results[name] = body));
    }
    for (const name of ['a', 'b', 'c']) {
      httpMock.expectOne(`/api/v1/${name}`).flush({}, unauthorized);
    }

    httpMock.expectOne(refreshUrl).flush(null, { status: 204, statusText: 'No Content' });

    for (const name of ['a', 'b', 'c']) {
      httpMock.expectOne(`/api/v1/${name}`).flush({ name });
    }
    expect(results).toEqual({ a: { name: 'a' }, b: { name: 'b' }, c: { name: 'c' } });
    expect(logout).not.toHaveBeenCalled();
  });

  it('fails every waiting request and logs out once when the shared refresh fails', () => {
    const errors: string[] = [];
    for (const name of ['a', 'b']) {
      http.get(`/api/v1/${name}`).subscribe({ next: () => fail('should not succeed'), error: () => errors.push(name) });
    }
    httpMock.expectOne('/api/v1/a').flush({}, unauthorized);
    httpMock.expectOne('/api/v1/b').flush({}, unauthorized);

    httpMock.expectOne(refreshUrl).flush({}, unauthorized);

    expect(errors.sort()).toEqual(['a', 'b']);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/login']);
  });

  it('starts a new refresh for a 401 that arrives after an earlier refresh has finished', () => {
    http.get('/api/v1/a').subscribe();
    httpMock.expectOne('/api/v1/a').flush({}, unauthorized);
    httpMock.expectOne(refreshUrl).flush(null, { status: 204, statusText: 'No Content' });
    httpMock.expectOne('/api/v1/a').flush({});

    http.get('/api/v1/b').subscribe();
    httpMock.expectOne('/api/v1/b').flush({}, unauthorized);
    httpMock.expectOne(refreshUrl).flush(null, { status: 204, statusText: 'No Content' });
    httpMock.expectOne('/api/v1/b').flush({});

    expect(logout).not.toHaveBeenCalled();
  });

  it('does not refresh a second time when the replayed request is rejected again', () => {
    let status: number | undefined;
    http.get('/api/v1/a').subscribe({ error: e => (status = e.status) });
    httpMock.expectOne('/api/v1/a').flush({}, unauthorized);
    httpMock.expectOne(refreshUrl).flush(null, { status: 204, statusText: 'No Content' });
    httpMock.expectOne('/api/v1/a').flush({}, unauthorized);

    httpMock.expectNone(refreshUrl);
    expect(status).toBe(401);
  });

  [
    `${environment.apiBaseUrl}/api/login_check`,
    `${environment.apiBaseUrl}/api/token/refresh`,
    `${environment.apiBaseUrl}/api/token/refresh/logout`
  ].forEach(url => {
    it(`a 401 from ${url} is passed through without a refresh, logout or redirect`, () => {
      let status: number | undefined;
      http.post(url, {}).subscribe({ error: e => (status = e.status) });

      const req = httpMock.expectOne(url);
      expect(req.request.withCredentials).toBeTrue();
      req.flush({}, unauthorized);

      expect(status).toBe(401);
      expect(logout).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });
  });

  [403, 404, 422, 500].forEach(status => {
    it(`passes a ${status} through without a refresh`, () => {
      let seen: number | undefined;
      http.get('/api/v1/a').subscribe({ error: e => (seen = e.status) });
      httpMock.expectOne('/api/v1/a').flush({}, { status, statusText: 'Error' });

      expect(seen).toBe(status);
      expect(logout).not.toHaveBeenCalled();
    });
  });
});
