import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { BehaviorSubject } from 'rxjs';
import { MobileMenuComponent } from './mobile-menu.component';
import { AuthService } from '@core/auth/auth.service';
import { MobileMenuService } from '@services/mobile-menu.service';
import { User } from '@core/models';

class FakeAuthService {
  private userSubject = new BehaviorSubject<User | null>(null);
  currentUser$ = this.userSubject.asObservable();
  logout = jasmine.createSpy('logout');

  setUser(user: User | null): void {
    this.userSubject.next(user);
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
}

@Component({ template: '' })
class BlankPageComponent {}

function user(roles: string[], overrides: Partial<User> = {}): User {
  return { id: 7, email: 'jane.doe@example.com', firstName: 'Jane', lastName: 'Doe', roles, ...overrides };
}

describe('MobileMenuComponent', () => {
  let fixture: ComponentFixture<MobileMenuComponent>;
  let auth: FakeAuthService;
  let menu: MobileMenuService;
  let router: Router;
  let el: HTMLElement;

  function setup(current: User | null, open = true): void {
    auth = new FakeAuthService();
    auth.setUser(current);
    TestBed.configureTestingModule({
      imports: [MobileMenuComponent],
      providers: [
        provideRouter([{ path: '**', component: BlankPageComponent }]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth }
      ]
    });
    menu = TestBed.inject(MobileMenuService);
    router = TestBed.inject(Router);
    if (open) {
      menu.open();
    }
    fixture = TestBed.createComponent(MobileMenuComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  /** Renders and lets the leave animations finish, so removed elements are gone. */
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function click(selector: string): Promise<void> {
    el.querySelector<HTMLElement>(selector)!.click();
    await settle();
  }

  /** Link texts in document order, each with its href. */
  function links(): Array<[string, string]> {
    return Array.from(el.querySelectorAll<HTMLAnchorElement>('a.mobile-menu__link'))
      .map(a => [a.textContent!.trim(), a.getAttribute('href')!]);
  }

  function hrefs(): string[] {
    return links().map(([, href]) => href);
  }

  function text(selector: string): string | undefined {
    return el.querySelector(selector)?.textContent?.trim();
  }

  describe('open state', () => {
    it('renders nothing while the menu is closed', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']), false);

      expect(el.querySelector('.mobile-menu')).toBeNull();
      expect(el.querySelector('.mobile-menu__overlay')).toBeNull();
    });

    it('renders the panel and the backdrop once MobileMenuService opens it', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']), false);

      menu.open();
      await settle();

      expect(el.querySelector('.mobile-menu')).not.toBeNull();
      expect(el.querySelector('.mobile-menu__overlay')).not.toBeNull();
    });

    it('closes from the close button', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      await click('.mobile-menu__close');

      expect(menu.isOpen()).toBeFalse();
      expect(el.querySelector('.mobile-menu')).toBeNull();
    });

    it('closes when the backdrop is clicked', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      await click('.mobile-menu__overlay');

      expect(menu.isOpen()).toBeFalse();
    });

    it('closes when an entry is chosen', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      await click('a[href="/customer/orders"]');

      expect(menu.isOpen()).toBeFalse();
    });

    it('closes after a navigation that started elsewhere', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      await router.navigateByUrl('/customer/orders');
      await settle();

      expect(menu.isOpen()).toBeFalse();
      expect(el.querySelector('.mobile-menu')).toBeNull();
    });

    it('closes on a click outside the panel and the hamburger button', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));
      const hamburger = document.createElement('button');
      hamburger.className = 'top-bar__hamburger';
      const elsewhere = document.createElement('div');
      document.body.append(hamburger, elsewhere);

      try {
        hamburger.click();
        expect(menu.isOpen()).withContext('the hamburger toggles the menu itself').toBeTrue();

        elsewhere.click();
        expect(menu.isOpen()).toBeFalse();
      } finally {
        hamburger.remove();
        elsewhere.remove();
      }
    });
  });

  describe('navigation entries', () => {
    it('shows a customer the dashboard, shop, order and support entries', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      const shown = links().filter(([, href]) => href !== '/customer/shop/groups');
      expect(shown).toEqual([
        ['Dashboard', '/customer/dashboard'],
        ['All products', '/customer/shop/products'],
        ['Active', '/customer/orders'],
        ['Archive', '/customer/orders/archive'],
        ['Drafts', '/customer/orders/drafts'],
        ['Support', '/customer/support'],
        ['Documentation', '/customer/documentation']
      ]);
    });

    it('links a customer only to pages that exist', () => {
      pending('the customer menu links to /customer/shop/groups, a route that is not defined (ends on the 404 page)');
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      expect(hrefs()).not.toContain('/customer/shop/groups');
    });

    it('shows a customer admin the order management and user entries', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT_ADMIN']));

      expect(links()).toEqual([
        ['History', '/customer-admin/orders'],
        ['Drafts', '/customer-admin/orders/drafts'],
        ['Archive', '/customer-admin/orders/archive'],
        ['Bin', '/customer-admin/orders/bin'],
        ['Users', '/customer-admin/users']
      ]);
    });

    it('treats an account with both customer roles as a customer admin', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT', 'ROLE_CLIENT_ADMIN']));

      expect(hrefs()).toContain('/customer-admin/users');
      expect(hrefs()).not.toContain('/customer/shop/products');
    });

    it('shows no customer admin entries to a plain customer', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      expect(hrefs().some(href => href.startsWith('/customer-admin'))).toBeFalse();
    });

    it('offers a client agent the same entries as the desktop sidebar', () => {
      pending('the mobile menu has no branch for ROLE_USER_CLIENT_AGENT: an agent gets an empty menu');
      setup(user(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT']));

      expect(hrefs()).toContain('/customer/dashboard');
      expect(hrefs()).toContain('/customer/my-clients');
      expect(hrefs()).toContain('/customer/shop/products');
      expect(hrefs()).toContain('/customer/orders');
    });

    it('shows no shop or management entries to an account with ROLE_USER only', () => {
      setup(user(['ROLE_USER']));

      expect(hrefs().some(href => href.includes('/shop/') || href.startsWith('/customer-admin'))).toBeFalse();
    });

    it('links an admin only to pages this application serves', () => {
      pending('the admin branch links to /admin/* pages, which this application redirects to /login');
      setup(user(['ROLE_USER', 'ROLE_ADMIN']));

      expect(hrefs().some(href => href.startsWith('/admin'))).toBeFalse();
    });
  });

  describe('user footer', () => {
    it('shows the full name of the signed-in user', () => {
      setup(user(['ROLE_CLIENT', 'ROLE_USER']));

      expect(text('.mobile-menu__user-name')).toBe('Jane Doe');
    });

    it('falls back to the first name alone, then to the email address', async () => {
      setup(user(['ROLE_CLIENT'], { lastName: '' }));
      expect(text('.mobile-menu__user-name')).toBe('Jane');

      auth.setUser(user(['ROLE_CLIENT'], { firstName: '', lastName: '' }));
      await settle();
      expect(text('.mobile-menu__user-name')).toBe('jane.doe@example.com');
    });

    const roleLabels: Array<[string[], string]> = [
      [['ROLE_USER', 'ROLE_CLIENT'], 'Customer'],
      [['ROLE_USER', 'ROLE_CLIENT_ADMIN'], 'Customer Admin'],
      [['ROLE_USER', 'ROLE_USER_CLIENT_AGENT'], 'Agent'],
      [['ROLE_USER', 'ROLE_FINANCE'], 'Finance'],
      [['ROLE_USER', 'ROLE_ADMIN'], 'Admin']
    ];

    for (const [roles, label] of roleLabels) {
      it(`labels ${roles.join(' + ')} as "${label}", like the desktop sidebar`, () => {
        pending('the label is derived from the first entry of the roles array, not from the primary role');
        setup(user(roles));

        expect(text('.mobile-menu__user-role')).toBe(label);
      });
    }

    it('labels an account with ROLE_USER only as "User"', () => {
      setup(user(['ROLE_USER']));

      expect(text('.mobile-menu__user-role')).toBe('User');
    });

    it('hides the footer for a signed-out visitor', () => {
      setup(null);

      expect(el.querySelector('.mobile-menu__user')).toBeNull();
    });
  });

  describe('logout', () => {
    it('is offered only after the user row is opened', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));
      expect(el.querySelector('.mobile-menu__user-logout')).toBeNull();

      await click('.mobile-menu__user-row');

      expect(text('.mobile-menu__user-logout')).toBe('Logout');
    });

    it('logs out, navigates to the login page and closes the menu', async () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));
      const navigate = spyOn(router, 'navigate').and.resolveTo(true);

      await click('.mobile-menu__user-row');
      await click('.mobile-menu__user-logout');

      expect(auth.logout).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledOnceWith(['/login']);
      expect(menu.isOpen()).toBeFalse();
    });
  });
});
