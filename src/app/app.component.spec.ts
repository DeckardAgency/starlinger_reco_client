import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { NgIf } from '@angular/common';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { AppComponent } from './app.component';
import { AuthService } from '@core/auth/auth.service';
import { AlertService } from '@core/services/alert.service';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { LoginModalService } from '@services/login-modal.service';
import { SidebarService } from '@services/sidebar.service';
import { LoggerService } from '@services/logger.service';
import { User, canShop } from '@core/models';

// Stand-ins for the shell parts: only their presence and bindings matter here.
@Component({ selector: 'app-top-bar', template: '' })
class TopBarStubComponent {}

@Component({ selector: 'app-sidebar', template: '' })
class SidebarStubComponent {}

@Component({ selector: 'app-mobile-menu', template: '' })
class MobileMenuStubComponent {}

@Component({ selector: 'app-account-notice-banner', template: '' })
class AccountNoticeBannerStubComponent {}

@Component({ selector: 'app-budget-bar', template: '' })
class BudgetBarStubComponent {}

@Component({ selector: 'app-alert', template: '' })
class AlertStubComponent {}

@Component({ selector: 'app-notification', template: '' })
class NotificationStubComponent {}

@Component({ selector: 'app-login-modal', template: '' })
class LoginModalStubComponent {
  @Input() isOpen = false;
  @Input() allowClose = true;
  @Output() isOpenChange = new EventEmitter<boolean>();
  @Output() loginSuccess = new EventEmitter<void>();
}

@Component({ selector: 'app-cart', template: '' })
class CartStubComponent {
  @Output() close = new EventEmitter<void>();
}

@Component({ selector: 'app-wishlist', template: '' })
class WishlistStubComponent {
  @Output() close = new EventEmitter<void>();
}

@Component({ template: '<p class="page">page</p>' })
class PageComponent {}

class FakeAuthService {
  private userSubject = new BehaviorSubject<User | null>(null);
  private authSubject = new BehaviorSubject<boolean>(false);
  isAuthenticated$ = this.authSubject.asObservable();
  currentUser$ = this.userSubject.asObservable();
  readonly sessionResolved = signal(false);
  logout = jasmine.createSpy('logout').and.callFake(() => this.setUser(null));
  checkSession = jasmine.createSpy('checkSession').and.callFake((): Observable<User | null> => of(this.userSubject.value));

  setUser(user: User | null): void {
    this.userSubject.next(user);
    this.authSubject.next(user !== null);
  }
  getCurrentUser(): User | null {
    return this.userSubject.value;
  }
  isAuthenticated(): boolean {
    return this.userSubject.value !== null;
  }
  hasRole(role: string): boolean {
    return !!this.userSubject.value?.roles.includes(role);
  }
  canShop(): boolean {
    return canShop(this.userSubject.value);
  }
}

class FakePopupService {
  readonly isCartOpen = signal(false);
  readonly isWishlistOpen = signal(false);
  closeCart = jasmine.createSpy('closeCart').and.callFake(() => this.isCartOpen.set(false));
  closeWishlist = jasmine.createSpy('closeWishlist').and.callFake(() => this.isWishlistOpen.set(false));
}

function client(overrides: Partial<NonNullable<User['client']>> = {}): NonNullable<User['client']> {
  return {
    '@id': '/api/v1/clients/3', '@type': 'Client', id: 3, name: 'Acme', code: 'ACME',
    isActive: true, isArchived: false, ...overrides
  };
}

function user(roles: string[], withClient = true): User {
  return {
    id: 7, email: 'jane.doe@example.com', firstName: 'Jane', lastName: 'Doe', roles,
    client: withClient ? client() : undefined
  };
}

const customer = (): User => user(['ROLE_USER', 'ROLE_CLIENT']);

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let el: HTMLElement;
  let auth: FakeAuthService;
  let router: Router;
  let cart: FakePopupService;
  let wishlist: FakePopupService;
  let alertService: jasmine.SpyObj<AlertService>;
  let logger: { debug: jasmine.Spy; info: jasmine.Spy; warn: jasmine.Spy; error: jasmine.Spy };

  /** Builds the shell at `url`; `resolved` is the state of AuthService.sessionResolved. */
  async function setup(options: { user?: User | null; resolved?: boolean; url?: string } = {}): Promise<void> {
    auth = new FakeAuthService();
    auth.setUser(options.user ?? null);
    auth.sessionResolved.set(options.resolved ?? true);
    cart = new FakePopupService();
    wishlist = new FakePopupService();
    alertService = jasmine.createSpyObj<AlertService>('AlertService', ['warning']);
    logger = {
      debug: jasmine.createSpy('debug'), info: jasmine.createSpy('info'),
      warn: jasmine.createSpy('warn'), error: jasmine.createSpy('error')
    };

    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', redirectTo: 'login' },
          { path: '404', component: PageComponent },
          { path: '**', component: PageComponent }
        ]),
        { provide: AuthService, useValue: auth },
        { provide: AlertService, useValue: alertService },
        { provide: CartService, useValue: cart },
        { provide: WishlistService, useValue: wishlist },
        { provide: LoggerService, useValue: { createLogger: () => logger } }
      ]
    });
    TestBed.overrideComponent(AppComponent, {
      set: {
        imports: [
          RouterOutlet, NgIf,
          TopBarStubComponent, SidebarStubComponent, MobileMenuStubComponent,
          AccountNoticeBannerStubComponent, BudgetBarStubComponent,
          LoginModalStubComponent, CartStubComponent, WishlistStubComponent,
          AlertStubComponent, NotificationStubComponent
        ]
      }
    });
    await TestBed.compileComponents();

    router = TestBed.inject(Router);
    await router.navigateByUrl(options.url ?? '/customer/dashboard');
    fixture = TestBed.createComponent(AppComponent);
    el = fixture.nativeElement;
    await render();
  }

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const has = (selector: string): boolean => el.querySelector(selector) !== null;

  function chrome(): Record<string, boolean> {
    return {
      topBar: has('app-top-bar'),
      sidebar: has('app-sidebar'),
      mobileMenu: has('app-mobile-menu'),
      noticeBanner: has('app-account-notice-banner')
    };
  }

  const noChrome = { topBar: false, sidebar: false, mobileMenu: false, noticeBanner: false };
  const fullChrome = { topBar: true, sidebar: true, mobileMenu: true, noticeBanner: true };

  describe('shell parts', () => {
    it('shows only a splash while the session of a visitor on a protected page is unresolved', async () => {
      await setup({ user: null, resolved: false });

      expect(has('.app__splash')).toBeTrue();
      expect(chrome()).toEqual(noChrome);
      expect(has('app-budget-bar')).toBeFalse();
    });

    it('drops the splash once the session is resolved as signed-out, still without chrome', async () => {
      await setup({ user: null, resolved: false });

      auth.sessionResolved.set(true);
      await render();

      expect(has('.app__splash')).toBeFalse();
      expect(chrome()).toEqual(noChrome);
      expect(el.querySelector('.app__main')!.classList).toContain('app__main--full');
    });

    it('renders the full chrome and the budget bar for a signed-in customer', async () => {
      await setup({ user: customer() });

      expect(chrome()).toEqual(fullChrome);
      expect(has('app-budget-bar')).toBeTrue();
      expect(has('.app__splash')).toBeFalse();
      expect(el.querySelector('.app__main')!.classList).not.toContain('app__main--full');
    });

    it('renders the chrome as soon as a pending session resolves to a signed-in user', async () => {
      await setup({ user: null, resolved: false });

      auth.setUser(customer());
      auth.sessionResolved.set(true);
      await render();

      expect(chrome()).toEqual(fullChrome);
      expect(has('.app__splash')).toBeFalse();
    });

    it('removes the chrome when the user signs out', async () => {
      await setup({ user: customer() });

      auth.setUser(null);
      await render();

      expect(chrome()).toEqual(noChrome);
      expect(has('app-budget-bar')).toBeFalse();
    });

    for (const role of ['ROLE_CLIENT_ADMIN', 'ROLE_USER_CLIENT_AGENT', 'ROLE_ADMIN']) {
      it(`renders the budget bar for ${role}`, async () => {
        await setup({ user: user(['ROLE_USER', role]) });

        expect(has('app-budget-bar')).toBeTrue();
      });
    }

    it('renders the chrome without the budget bar for a finance user', async () => {
      await setup({ user: user(['ROLE_USER', 'ROLE_FINANCE']) });

      expect(chrome()).toEqual(fullChrome);
      expect(has('app-budget-bar')).toBeFalse();
    });

    it('renders the chrome without the budget bar for an account with ROLE_USER only', async () => {
      await setup({ user: user(['ROLE_USER']) });

      expect(chrome()).toEqual(fullChrome);
      expect(has('app-budget-bar')).toBeFalse();
    });

    it('always renders the alert and notification hosts and the routed page', async () => {
      await setup({ user: null });

      expect(has('app-alert')).toBeTrue();
      expect(has('app-notification')).toBeTrue();
      expect(has('.app__main .page')).toBeTrue();
    });

    it('widens the main area while the sidebar is collapsed', async () => {
      await setup({ user: customer() });
      const main = el.querySelector('.app__main')!;
      expect(main.classList).not.toContain('app__main--collapsed');

      TestBed.inject(SidebarService).toggleSidebar();
      await render();

      expect(main.classList).toContain('app__main--collapsed');
    });
  });

  describe('public routes', () => {
    for (const url of ['/login', '/forgot-password', '/reset-password?token=abc', '/register', '/no-client']) {
      it(`renders neither chrome nor splash on ${url}, even for a signed-in user`, async () => {
        await setup({ user: customer(), url });

        expect(chrome()).toEqual(noChrome);
        expect(has('app-budget-bar')).toBeFalse();
        expect(has('.app__splash')).toBeFalse();
        expect(el.querySelector('.app')!.classList).toContain('app--auth-page');
      });
    }

    it('shows no splash on the login page while the session is unresolved', async () => {
      await setup({ user: null, resolved: false, url: '/login' });

      expect(has('.app__splash')).toBeFalse();
      expect(has('.app__main .page')).toBeTrue();
    });

    it('hides the chrome after navigating from a protected page to the login page', async () => {
      await setup({ user: customer() });

      await router.navigateByUrl('/login');
      await render();

      expect(chrome()).toEqual(noChrome);
    });

    it('treats a redirect that ends on the login page as the login page', async () => {
      await setup({ user: customer() });

      await router.navigateByUrl('/');
      await render();

      expect(router.url).toBe('/login');
      expect(chrome()).toEqual(noChrome);
      expect(el.querySelector('.app')!.classList).toContain('app--auth-page');
    });

    it('shows the chrome again after leaving the login page', async () => {
      await setup({ user: customer(), url: '/login' });

      await router.navigateByUrl('/customer/dashboard');
      await render();

      expect(chrome()).toEqual(fullChrome);
      expect(el.querySelector('.app')!.classList).not.toContain('app--auth-page');
    });

    it('marks the 404 page', async () => {
      await setup({ user: customer(), url: '/404' });
      expect(el.querySelector('.app')!.classList).toContain('app--404-page');

      await router.navigateByUrl('/customer/dashboard');
      await render();
      expect(el.querySelector('.app')!.classList).not.toContain('app--404-page');
    });
  });

  describe('login modal', () => {
    it('is not rendered until it is requested', async () => {
      await setup({ user: null });

      expect(has('app-login-modal')).toBeFalse();
    });

    it('opens, without a close option, for a signed-out visitor on a protected page', async () => {
      await setup({ user: null });

      TestBed.inject(LoginModalService).open();
      await render();

      const modal = fixture.debugElement.query(node => node.name === 'app-login-modal').componentInstance as LoginModalStubComponent;
      expect(modal.isOpen).toBeTrue();
      expect(modal.allowClose).toBeFalse();
    });

    it('closes through LoginModalService when the modal asks to close', async () => {
      await setup({ user: null });
      const loginModal = TestBed.inject(LoginModalService);
      loginModal.open();
      await render();
      const closeSpy = spyOn(loginModal, 'close').and.callThrough();

      const modal = fixture.debugElement.query(node => node.name === 'app-login-modal').componentInstance as LoginModalStubComponent;
      modal.isOpenChange.emit(false);
      await render();

      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(modal.isOpen).toBeFalse();
    });

    it('navigates to the customer dashboard after a successful login', async () => {
      await setup({ user: null });
      TestBed.inject(LoginModalService).open();
      await render();
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);

      const modal = fixture.debugElement.query(node => node.name === 'app-login-modal').componentInstance as LoginModalStubComponent;
      modal.loginSuccess.emit();

      expect(navigate).toHaveBeenCalledOnceWith('/customer/dashboard');
    });

    it('returns to the page the guard stored after a successful login', async () => {
      await setup({ user: null });
      const loginModal = TestBed.inject(LoginModalService);
      loginModal.setReturnUrl('/customer/orders/42');
      loginModal.open();
      await render();
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);

      const modal = fixture.debugElement.query(node => node.name === 'app-login-modal').componentInstance as LoginModalStubComponent;
      modal.loginSuccess.emit();

      expect(navigate).toHaveBeenCalledOnceWith('/customer/orders/42');
    });

    it('is not rendered on the login page', async () => {
      await setup({ user: null, url: '/login' });

      TestBed.inject(LoginModalService).open();
      await render();

      expect(has('app-login-modal')).toBeFalse();
    });
  });

  describe('cart and wishlist popups', () => {
    it('renders the cart popup while it is open and closes it through CartService', async () => {
      await setup({ user: customer() });
      expect(has('app-cart')).toBeFalse();

      cart.isCartOpen.set(true);
      await render();
      const popup = fixture.debugElement.query(node => node.name === 'app-cart').componentInstance as CartStubComponent;

      popup.close.emit();
      await render();

      expect(cart.closeCart).toHaveBeenCalledTimes(1);
      expect(has('app-cart')).toBeFalse();
    });

    it('renders the wishlist popup while it is open and closes it through WishlistService', async () => {
      await setup({ user: customer() });

      wishlist.isWishlistOpen.set(true);
      await render();
      const popup = fixture.debugElement.query(node => node.name === 'app-wishlist').componentInstance as WishlistStubComponent;

      popup.close.emit();
      await render();

      expect(wishlist.closeWishlist).toHaveBeenCalledTimes(1);
      expect(has('app-wishlist')).toBeFalse();
    });

    it('never renders the popups for a user who cannot shop', async () => {
      await setup({ user: user(['ROLE_USER', 'ROLE_FINANCE']) });

      cart.isCartOpen.set(true);
      wishlist.isWishlistOpen.set(true);
      await render();

      expect(has('app-cart')).toBeFalse();
      expect(has('app-wishlist')).toBeFalse();
    });
  });

  describe('archived client re-check', () => {
    it('re-validates the session once at start for a signed-in user with a client', async () => {
      await setup({ user: customer() });

      expect(auth.checkSession).toHaveBeenCalledTimes(1);
      expect(auth.logout).not.toHaveBeenCalled();
    });

    it('does not check a signed-out visitor', async () => {
      await setup({ user: null });

      expect(auth.checkSession).not.toHaveBeenCalled();
    });

    it('does not check a user without a client', async () => {
      await setup({ user: user(['ROLE_USER', 'ROLE_ADMIN'], false) });

      expect(auth.checkSession).not.toHaveBeenCalled();
    });

    it('does not check again on navigations within five minutes, and checks again afterwards', fakeAsync(() => {
      setup({ user: customer() });
      tick();
      expect(auth.checkSession).toHaveBeenCalledTimes(1);

      tick(4 * 60 * 1000);
      router.navigateByUrl('/customer/orders');
      tick();
      expect(auth.checkSession).toHaveBeenCalledTimes(1);

      tick(60 * 1000);
      router.navigateByUrl('/customer/shop/products');
      tick();
      expect(auth.checkSession).toHaveBeenCalledTimes(2);
    }));

    it('logs the user out, returns to the start page and explains why when the client is archived', fakeAsync(() => {
      setup({ user: customer() });
      tick();
      const navigate = spyOn(router, 'navigate').and.resolveTo(true);
      const loginModal = TestBed.inject(LoginModalService);
      const open = spyOn(loginModal, 'open').and.callThrough();
      auth.checkSession.and.callFake(() => of({ ...customer(), client: client({ isArchived: true }) }));

      tick(5 * 60 * 1000);
      router.navigateByUrl('/customer/orders');
      tick();

      expect(auth.logout).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledOnceWith(['/']);
      expect(alertService.warning).not.toHaveBeenCalled();

      tick(500);
      expect(open).toHaveBeenCalledTimes(1);
      expect(alertService.warning).toHaveBeenCalledOnceWith(
        'Your company account has been archived. Please contact support for assistance.',
        'Account archived'
      );
    }));

    it('keeps the user signed in when the re-check fails, and keeps checking later', fakeAsync(() => {
      setup({ user: customer() });
      tick();
      auth.checkSession.and.returnValue(throwError(() => new Error('network down')));

      tick(5 * 60 * 1000);
      router.navigateByUrl('/customer/orders');
      tick();

      expect(auth.checkSession).toHaveBeenCalledTimes(2);
      expect(auth.logout).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalled();

      auth.checkSession.and.callFake(() => of(customer()));
      tick(5 * 60 * 1000);
      router.navigateByUrl('/customer/shop/products');
      tick();
      expect(auth.checkSession).toHaveBeenCalledTimes(3);
    }));
  });
});
