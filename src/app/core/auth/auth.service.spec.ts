import { PLATFORM_ID } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { LoggerService } from '@services/logger.service';
import { environment } from '@env/environment';

/**
 * Auth is cookie-based: the service stores no tokens, authenticates via /api/login_check
 * (which sets HttpOnly cookies and returns 204), and hydrates the user from /api/me. The
 * constructor defers a /api/me validation to a microtask, so tests flush that first.
 */
describe('AuthService (cookie auth)', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  const meUrl = `${environment.apiBaseUrl}/api/me`;
  const loginUrl = `${environment.apiBaseUrl}/api/login_check`;
  const logoutUrl = `${environment.apiBaseUrl}/api/token/refresh/logout`;
  const USER_KEY = 'currentUser';

  const meUser = {
    id: 1, email: 'test@test.com', username: 'test',
    firstName: 'Test', lastName: 'User', roles: ['ROLE_USER'], client: null
  };

  function build(): void {
    TestBed.resetTestingModule();
    const loggerSpy = jasmine.createSpyObj('LoggerService', ['createLogger']);
    loggerSpy.createLogger.and.returnValue({
      debug() {}, info() {}, warn() {}, error() {}
    } as any);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [AuthService, { provide: LoggerService, useValue: loggerSpy }]
    });
    httpMock = TestBed.inject(HttpTestingController);
    service = TestBed.inject(AuthService);
  }

  // Build the service and resolve the deferred /api/me validation.
  function boot(meStatus = 401, meBody: any = {}): void {
    build();
    flushMicrotasks();
    const req = httpMock.expectOne(meUrl);
    expect(req.request.withCredentials).toBe(true);
    if (meStatus >= 400) {
      req.flush({}, { status: meStatus, statusText: 'x' });
    } else {
      req.flush(meBody);
    }
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => { try { httpMock.verify(); } catch {} localStorage.clear(); });

  it('is unauthenticated when /me returns 401', fakeAsync(() => {
    boot(401);
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.getCurrentUser()).toBeNull();
  }));

  it('login posts credentials then hydrates via /me, storing no tokens', fakeAsync(() => {
    boot(401);
    let result: boolean | undefined;
    service.login('test@test.com', 'pw').subscribe(r => (result = r));

    const loginReq = httpMock.expectOne(loginUrl);
    expect(loginReq.request.method).toBe('POST');
    expect(loginReq.request.withCredentials).toBe(true);
    loginReq.flush(null, { status: 204, statusText: 'No Content' });

    httpMock.expectOne(meUrl).flush(meUser);
    flushMicrotasks();

    expect(result).toBeTrue();
    expect(service.isAuthenticated()).toBeTrue();
    expect(service.getCurrentUser()?.email).toBe('test@test.com');
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
  }));

  it('login rejects an archived client and does not authenticate', fakeAsync(() => {
    boot(401);
    let errored = false;
    service.login('t@t.com', 'pw').subscribe({ next: () => {}, error: () => (errored = true) });
    httpMock.expectOne(loginUrl).flush(null, { status: 204, statusText: 'No Content' });
    httpMock.expectOne(meUrl).flush({
      ...meUser, client: { id: 9, name: 'X', code: 'X', isActive: false, isArchived: true }
    });
    httpMock.expectOne(logoutUrl).flush({}); // archived path triggers a server logout
    flushMicrotasks();
    expect(errored).toBeTrue();
    expect(service.isAuthenticated()).toBeFalse();
  }));

  it('login surfaces a 401 error', fakeAsync(() => {
    boot(401);
    let errored = false;
    service.login('bad', 'bad').subscribe({ next: () => {}, error: () => (errored = true) });
    httpMock.expectOne(loginUrl).flush({}, { status: 401, statusText: 'Unauthorized' });
    flushMicrotasks();
    expect(errored).toBeTrue();
  }));

  it('logout posts to /api/token/refresh/logout and clears the user', fakeAsync(() => {
    boot(200, meUser);
    expect(service.isAuthenticated()).toBeTrue();
    service.logout();
    httpMock.expectOne(logoutUrl).flush({});
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.getCurrentUser()).toBeNull();
    expect(localStorage.getItem(USER_KEY)).toBeNull();
  }));

  it('logout wipes the per-user storage (cart, wishlist, agent client) and announces the session end', fakeAsync(() => {
    boot(200, meUser);
    const keys = ['cart_items', 'wishlist_items', 'agentSelectedClient'];
    keys.forEach(key => localStorage.setItem(key, '[{"id":1}]'));
    let ended = 0;
    service.sessionEnded$.subscribe(() => ended++);

    service.logout();
    httpMock.expectOne(logoutUrl).flush({});

    keys.forEach(key => expect(localStorage.getItem(key)).toBeNull());
    expect(ended).toBe(1);
  }));

  it('logout forgets the dismissed account notices and leaves other session storage alone', fakeAsync(() => {
    boot(200, meUser);
    sessionStorage.setItem('accountNoticeDismissed:7:no-delivery-address', '1');
    sessionStorage.setItem('accountNoticeDismissed:8:no-role', '1');
    sessionStorage.setItem('unrelated', 'kept');

    service.logout();
    httpMock.expectOne(logoutUrl).flush({});

    expect(sessionStorage.getItem('accountNoticeDismissed:7:no-delivery-address')).toBeNull();
    expect(sessionStorage.getItem('accountNoticeDismissed:8:no-role')).toBeNull();
    expect(sessionStorage.getItem('unrelated')).toBe('kept');
    sessionStorage.removeItem('unrelated');
  }));

  it('getToken / getRefreshToken return null (tokens are HttpOnly)', fakeAsync(() => {
    boot(401);
    expect(service.getToken()).toBeNull();
    expect(service.getRefreshToken()).toBeNull();
  }));

  it('restores a cached user synchronously, then validates via /me', fakeAsync(() => {
    localStorage.setItem(USER_KEY, JSON.stringify({
      id: 1, email: 'c@c.com', firstName: 'C', lastName: 'D', roles: ['ROLE_CLIENT']
    }));
    build();
    expect(service.isAuthenticated()).toBeTrue();
    expect(service.getCurrentUser()?.email).toBe('c@c.com');
    flushMicrotasks();
    httpMock.expectOne(meUrl).flush({ ...meUser, email: 'c@c.com' });
    expect(service.isAuthenticated()).toBeTrue();
  }));

  it('hasRole / getClientInfo / isClientArchived read the current user', fakeAsync(() => {
    boot(200, {
      ...meUser, roles: ['ROLE_ADMIN', 'ROLE_USER'],
      client: { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false }
    });
    expect(service.hasRole('ROLE_ADMIN')).toBeTrue();
    expect(service.hasRole('ROLE_MISSING')).toBeFalse();
    expect(service.getClientInfo()).toEqual({ name: 'Acme', code: 'AC' });
    expect(service.isClientArchived()).toBeFalse();
  }));

  it('keeps the client\'s hasActiveDeliveryAddress flag from /me (drives the missing-address banner)', fakeAsync(() => {
    boot(200, {
      ...meUser, roles: ['ROLE_CLIENT', 'ROLE_USER'],
      client: { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false, hasActiveDeliveryAddress: false }
    });
    expect(service.getCurrentUser()?.client?.hasActiveDeliveryAddress).toBeFalse();
  }));

  it('keeps the client\'s purchase limit and open payments from /me (drives the budget strip)', fakeAsync(() => {
    boot(200, {
      ...meUser, roles: ['ROLE_CLIENT', 'ROLE_USER'],
      client: { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false, purchaseLimit: 1000, amountSpent: 250.5, isClientAgent: false }
    });
    const client = service.getCurrentUser()?.client;
    expect(client?.purchaseLimit).toBe(1000);
    expect(client?.amountSpent).toBe(250.5);
    expect(client?.isClientAgent).toBeFalse();
  }));

  it('keeps the client\'s VAT exemption from /me, a missing flag meaning it pays VAT', fakeAsync(() => {
    boot(200, {
      ...meUser, roles: ['ROLE_CLIENT', 'ROLE_USER'],
      client: { id: 3, name: 'Acme', code: null, isActive: true, isArchived: false, vatExempt: true }
    });
    expect(service.getCurrentUser()?.client?.vatExempt).toBeTrue();
    expect(service.getCurrentUser()?.client?.code).toBeNull();
  }));

  it('treats a /me client without vatExempt as paying VAT', fakeAsync(() => {
    boot(200, {
      ...meUser, roles: ['ROLE_CLIENT', 'ROLE_USER'],
      client: { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false }
    });
    expect(service.getCurrentUser()?.client?.vatExempt).toBeFalse();
  }));

  it('maps a missing purchase limit / open payments to null', fakeAsync(() => {
    boot(200, {
      ...meUser, roles: ['ROLE_CLIENT', 'ROLE_USER'],
      client: { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false }
    });
    expect(service.getCurrentUser()?.client?.purchaseLimit).toBeNull();
    expect(service.getCurrentUser()?.client?.amountSpent).toBeNull();
  }));

  it('canShop: ROLE_USER alone cannot shop, every ordering role can', fakeAsync(() => {
    // ROLE_USER only means "authenticated" and grants no webshop access
    boot(200, { ...meUser, roles: ['ROLE_USER'] });
    expect(service.canShop()).toBeFalse();

    for (const role of ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_ADMIN', 'ROLE_USER_CLIENT_AGENT']) {
      localStorage.clear();
      boot(200, { ...meUser, roles: [role, 'ROLE_USER'] });
      expect(service.canShop()).withContext(role).toBeTrue();
    }
  }));

  it('getUserFullName falls back to email when names are empty', fakeAsync(() => {
    boot(200, { ...meUser, firstName: '', lastName: '' });
    expect(service.getUserFullName()).toBe('test@test.com');
  }));
});

describe('AuthService (session lifecycle)', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  const meUrl = `${environment.apiBaseUrl}/api/me`;
  const loginUrl = `${environment.apiBaseUrl}/api/login_check`;
  const logoutUrl = `${environment.apiBaseUrl}/api/token/refresh/logout`;
  const forgotUrl = `${environment.apiBaseUrl}/api/auth/forgot-password`;
  const SESSION_KEYS = ['cart_items', 'wishlist_items', 'agentSelectedClient'];

  const meUser = {
    id: 5, email: 'buyer@example.test', username: 'buyer',
    firstName: 'Bea', lastName: 'Buyer', roles: ['ROLE_CLIENT', 'ROLE_USER'],
    client: { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false }
  };

  function build(platformId: 'browser' | 'server' = 'browser'): void {
    const loggerSpy = jasmine.createSpyObj('LoggerService', ['createLogger']);
    loggerSpy.createLogger.and.returnValue({ debug() {}, info() {}, warn() {}, error() {} });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: platformId },
        { provide: LoggerService, useValue: loggerSpy }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    service = TestBed.inject(AuthService);
  }

  /** Builds the service and answers the startup /api/me validation. */
  function boot(status: number, body: object = {}): void {
    build();
    flushMicrotasks();
    const req = httpMock.expectOne(meUrl);
    if (status >= 400) {
      req.flush({}, { status, statusText: 'Error' });
    } else {
      req.flush(body);
    }
  }

  function cacheUser(): void {
    localStorage.setItem('currentUser', JSON.stringify(meUser));
  }

  function fillSessionStorage(): void {
    SESSION_KEYS.forEach(key => localStorage.setItem(key, '[{"id":1}]'));
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  describe('login', () => {
    it('sends the identifier as "username" whether it is an e-mail address or a user name', fakeAsync(() => {
      boot(401);
      for (const identifier of ['buyer@example.test', 'buyer']) {
        service.login(identifier, 'Secret-123').subscribe();
        const req = httpMock.expectOne(loginUrl);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ username: identifier, password: 'Secret-123' });
        expect(req.request.withCredentials).toBeTrue();
        req.flush(null, { status: 204, statusText: 'No Content' });
        const me = httpMock.expectOne(meUrl);
        expect(me.request.method).toBe('GET');
        expect(me.request.withCredentials).toBeTrue();
        me.flush(meUser);
      }
      expect(service.getCurrentUser()?.username).toBe('buyer');
    }));

    it('caches the profile and marks the session as resolved', fakeAsync(() => {
      boot(401);
      service.login('buyer', 'Secret-123').subscribe();
      httpMock.expectOne(loginUrl).flush(null, { status: 204, statusText: 'No Content' });
      httpMock.expectOne(meUrl).flush(meUser);

      expect(JSON.parse(localStorage.getItem('currentUser')!).email).toBe('buyer@example.test');
      expect(service.sessionResolved()).toBeTrue();
    }));

    it('passes the HTTP error of a rejected login through and stays signed out', fakeAsync(() => {
      boot(401);
      let error: { status?: number } | undefined;
      service.login('buyer', 'wrong').subscribe({ error: e => (error = e) });
      httpMock.expectOne(loginUrl).flush({ message: 'Invalid credentials.' }, { status: 401, statusText: 'Unauthorized' });

      expect(error?.status).toBe(401);
      expect(service.isAuthenticated()).toBeFalse();
      expect(localStorage.getItem('currentUser')).toBeNull();
    }));

    it('fails with a profile message when /api/me cannot be loaded after a successful login', fakeAsync(() => {
      boot(401);
      let error: Error | undefined;
      service.login('buyer', 'Secret-123').subscribe({ error: e => (error = e) });
      httpMock.expectOne(loginUrl).flush(null, { status: 204, statusText: 'No Content' });
      httpMock.expectOne(meUrl).flush({}, { status: 500, statusText: 'Server Error' });

      expect(error?.message).toBe('Could not load your profile. Please try again.');
      expect(service.isAuthenticated()).toBeFalse();
    }));

    it('explains an archived company and ends the server session', fakeAsync(() => {
      boot(401);
      let error: Error | undefined;
      service.login('buyer', 'Secret-123').subscribe({ error: e => (error = e) });
      httpMock.expectOne(loginUrl).flush(null, { status: 204, statusText: 'No Content' });
      httpMock.expectOne(meUrl).flush({ ...meUser, client: { ...meUser.client, isArchived: true } });

      const logout = httpMock.expectOne(logoutUrl);
      expect(logout.request.method).toBe('POST');
      expect(logout.request.withCredentials).toBeTrue();
      logout.flush(null, { status: 204, statusText: 'No Content' });
      expect(error?.message).toContain('has been archived');
      expect(localStorage.getItem('currentUser')).toBeNull();
    }));
  });

  describe('logout', () => {
    it('clears the local session even when the logout request fails', fakeAsync(() => {
      boot(200, meUser);
      fillSessionStorage();

      service.logout();
      const req = httpMock.expectOne(logoutUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.withCredentials).toBeTrue();
      req.flush({}, { status: 500, statusText: 'Server Error' });

      expect(service.isAuthenticated()).toBeFalse();
      expect(service.getCurrentUser()).toBeNull();
      expect(localStorage.getItem('currentUser')).toBeNull();
      SESSION_KEYS.forEach(key => expect(localStorage.getItem(key)).withContext(key).toBeNull());
    }));

    it('publishes the signed-out state to subscribers', fakeAsync(() => {
      boot(200, meUser);
      const states: boolean[] = [];
      const users: (string | null)[] = [];
      service.isAuthenticated$.subscribe(value => states.push(value));
      service.currentUser$.subscribe(user => users.push(user?.email ?? null));

      service.logout();
      httpMock.expectOne(logoutUrl).flush(null, { status: 204, statusText: 'No Content' });

      expect(states).toEqual([true, false]);
      expect(users).toEqual(['buyer@example.test', null]);
    }));
  });

  describe('checkSession', () => {
    it('shares one in-flight /api/me request between concurrent callers', fakeAsync(() => {
      boot(401);
      const seen: (string | null)[] = [];
      service.checkSession().subscribe(user => seen.push(user?.email ?? null));
      service.checkSession().subscribe(user => seen.push(user?.email ?? null));

      httpMock.expectOne(meUrl).flush(meUser);

      expect(seen).toEqual(['buyer@example.test', 'buyer@example.test']);
      expect(service.isAuthenticated()).toBeTrue();
    }));

    it('reuses the startup validation that is still in flight', fakeAsync(() => {
      build();
      flushMicrotasks();
      let seen: string | null | undefined;
      service.checkSession().subscribe(user => (seen = user?.email ?? null));

      httpMock.expectOne(meUrl).flush(meUser);

      expect(seen).toBe('buyer@example.test');
    }));

    it('sends a fresh request once the previous check has completed', fakeAsync(() => {
      boot(200, meUser);
      service.checkSession().subscribe();
      httpMock.expectOne(meUrl).flush({ ...meUser, firstName: 'Changed' });

      expect(service.getCurrentUser()?.firstName).toBe('Changed');
      expect(JSON.parse(localStorage.getItem('currentUser')!).firstName).toBe('Changed');
    }));

    it('signs out and ends the server session when the client turns out to be archived', fakeAsync(() => {
      cacheUser();
      fillSessionStorage();
      build();
      expect(service.isAuthenticated()).toBeTrue();
      flushMicrotasks();
      let ended = 0;
      service.sessionEnded$.subscribe(() => ended++);

      httpMock.expectOne(meUrl).flush({ ...meUser, client: { ...meUser.client, isArchived: true } });
      httpMock.expectOne(logoutUrl).flush(null, { status: 204, statusText: 'No Content' });

      expect(service.isAuthenticated()).toBeFalse();
      expect(localStorage.getItem('currentUser')).toBeNull();
      SESSION_KEYS.forEach(key => expect(localStorage.getItem(key)).withContext(key).toBeNull());
      expect(ended).toBe(1);
    }));

    [401, 403].forEach(status => {
      it(`ends the session and wipes the per-user data when /api/me answers ${status}`, fakeAsync(() => {
        cacheUser();
        fillSessionStorage();
        build();
        flushMicrotasks();
        let ended = 0;
        let emitted: unknown = 'nothing';
        service.sessionEnded$.subscribe(() => ended++);
        service.checkSession().subscribe(user => (emitted = user));

        httpMock.expectOne(meUrl).flush({}, { status, statusText: 'Denied' });

        expect(emitted).toBeNull();
        expect(service.isAuthenticated()).toBeFalse();
        expect(localStorage.getItem('currentUser')).toBeNull();
        SESSION_KEYS.forEach(key => expect(localStorage.getItem(key)).withContext(key).toBeNull());
        expect(ended).toBe(1);
        expect(service.sessionResolved()).toBeTrue();
      }));
    });

    [0, 500, 503].forEach(status => {
      it(`keeps the cart, wishlist and agent selection when /api/me fails with ${status}`, fakeAsync(() => {
        cacheUser();
        fillSessionStorage();
        build();
        flushMicrotasks();
        let ended = 0;
        service.sessionEnded$.subscribe(() => ended++);

        const req = httpMock.expectOne(meUrl);
        if (status === 0) {
          req.error(new ProgressEvent('error'));
        } else {
          req.flush({}, { status, statusText: 'Unavailable' });
        }

        SESSION_KEYS.forEach(key => expect(localStorage.getItem(key)).withContext(key).toBe('[{"id":1}]'));
        expect(ended).toBe(0);
        expect(service.sessionResolved()).toBeTrue();
      }));
    });

    it('a 401 after an earlier transient failure still wipes the per-user data', fakeAsync(() => {
      cacheUser();
      fillSessionStorage();
      boot(503);
      expect(localStorage.getItem('cart_items')).not.toBeNull();

      service.checkSession().subscribe();
      httpMock.expectOne(meUrl).flush({}, { status: 401, statusText: 'Unauthorized' });

      SESSION_KEYS.forEach(key => expect(localStorage.getItem(key)).withContext(key).toBeNull());
    }));
  });

  describe('startup', () => {
    it('leaves the session unresolved until /api/me has answered', fakeAsync(() => {
      build();
      flushMicrotasks();
      expect(service.sessionResolved()).toBeFalse();

      httpMock.expectOne(meUrl).flush(meUser);

      expect(service.sessionResolved()).toBeTrue();
    }));

    it('ignores an unreadable cached profile', fakeAsync(() => {
      localStorage.setItem('currentUser', '{not json');
      build();
      expect(service.isAuthenticated()).toBeFalse();
      flushMicrotasks();
      httpMock.expectOne(meUrl).flush({}, { status: 401, statusText: 'Unauthorized' });
    }));

    it('does nothing on the server: no request, no cached user', fakeAsync(() => {
      cacheUser();
      build('server');
      flushMicrotasks();

      httpMock.expectNone(meUrl);
      expect(service.isAuthenticated()).toBeFalse();
      expect(service.getCurrentUser()).toBeNull();
      expect(service.sessionResolved()).toBeFalse();
    }));
  });

  describe('profile helpers', () => {
    it('forgotPassword posts the e-mail address and passes errors through', fakeAsync(() => {
      boot(401);
      let completed = false;
      service.forgotPassword('buyer@example.test').subscribe({ complete: () => (completed = true) });
      const req = httpMock.expectOne(forgotUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ email: 'buyer@example.test' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      expect(completed).toBeTrue();

      let status: number | undefined;
      service.forgotPassword('buyer@example.test').subscribe({ error: e => (status = e.status) });
      httpMock.expectOne(forgotUrl).flush({}, { status: 429, statusText: 'Too Many Requests' });
      expect(status).toBe(429);
    }));

    it('updateCurrentUser merges the change into the user and the cache', fakeAsync(() => {
      boot(200, meUser);
      service.updateCurrentUser({ firstName: 'Bianca' });

      expect(service.getCurrentUser()?.firstName).toBe('Bianca');
      expect(service.getCurrentUser()?.email).toBe('buyer@example.test');
      expect(JSON.parse(localStorage.getItem('currentUser')!).firstName).toBe('Bianca');
      expect(service.getUserFullName()).toBe('Bianca Buyer');
    }));

    it('updateCurrentUser does not create a user while signed out', fakeAsync(() => {
      boot(401);
      service.updateCurrentUser({ firstName: 'Ghost' });

      expect(service.getCurrentUser()).toBeNull();
      expect(localStorage.getItem('currentUser')).toBeNull();
      expect(service.getUserFullName()).toBe('');
      expect(service.hasClient()).toBeFalse();
      expect(service.getClientInfo()).toBeNull();
    }));

    it('reports the client assignment and the archived flag', fakeAsync(() => {
      boot(200, { ...meUser, client: null });
      expect(service.hasClient()).toBeFalse();
      expect(service.isClientArchived()).toBeFalse();

      service.checkSession().subscribe();
      httpMock.expectOne(meUrl).flush(meUser);
      expect(service.hasClient()).toBeTrue();
    }));
  });
});
