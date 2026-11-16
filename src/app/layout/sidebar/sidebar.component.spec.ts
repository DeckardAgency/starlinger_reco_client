import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { BehaviorSubject } from 'rxjs';
import { SidebarComponent } from './sidebar.component';
import { AuthService } from '@core/auth/auth.service';
import { SidebarService } from '@services/sidebar.service';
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

function user(roles: string[], overrides: Partial<User> = {}): User {
  return { id: 7, email: 'jane.doe@example.com', firstName: 'Jane', lastName: 'Doe', roles, ...overrides };
}

describe('SidebarComponent', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  let auth: FakeAuthService;
  let sidebarService: SidebarService;
  let router: Router;
  let el: HTMLElement;

  function setup(current: User | null): void {
    auth = new FakeAuthService();
    auth.setUser(current);
    TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth }
      ]
    });
    sidebarService = TestBed.inject(SidebarService);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(SidebarComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  /** Visible link texts mapped to their href. */
  function links(): Record<string, string> {
    const result: Record<string, string> = {};
    el.querySelectorAll<HTMLAnchorElement>('a').forEach(a => {
      result[a.textContent!.trim()] = a.getAttribute('href')!;
    });
    return result;
  }

  function text(selector: string): string | undefined {
    return el.querySelector(selector)?.textContent?.trim();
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

  function sectionHeader(label: string): HTMLElement {
    return Array.from(el.querySelectorAll<HTMLElement>('.sidebar__item--expandable > .sidebar__link'))
      .find(node => node.textContent!.trim() === label)!;
  }

  describe('navigation entries', () => {
    it('shows a customer the dashboard, shop and order entries with their links', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      expect(links()).toEqual({
        'Dashboard': '/customer/dashboard',
        'All products': '/customer/shop/products',
        'All orders': '/customer/orders',
        'Archive': '/customer/orders/archive',
        'Drafts': '/customer/orders/drafts',
        'Support': '/customer/support',
        'Documentation': '/customer/documentation'
      });
    });

    it('adds the My Customers entry for a client agent only', () => {
      setup(user(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT']));

      expect(links()['My Customers']).toBe('/customer/my-clients');
      expect(links()['Dashboard']).toBe('/customer/dashboard');
      expect(links()['All products']).toBe('/customer/shop/products');
      expect(links()['Support']).toBe('/customer/support');
    });

    for (const role of ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_FINANCE', 'ROLE_ADMIN']) {
      it(`does not offer My Customers to ${role}`, () => {
        setup(user(['ROLE_USER', role]));

        expect(links()['My Customers']).toBeUndefined();
      });
    }

    it('does not offer My Customers to an account with ROLE_USER only', () => {
      setup(user(['ROLE_USER']));

      expect(links()['My Customers']).toBeUndefined();
      expect(links()['Dashboard']).toBe('/customer/dashboard');
    });

    it('sends a customer admin to the customer-admin support and documentation pages', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT_ADMIN']));

      expect(links()['Support']).toBe('/customer-admin/support');
      expect(links()['Documentation']).toBe('/customer-admin/documentation');
      expect(links()['Dashboard']).toBe('/customer/dashboard');
    });

    it('sends an admin to the customer-admin support and documentation pages', () => {
      setup(user(['ROLE_USER', 'ROLE_ADMIN']));

      expect(links()['Support']).toBe('/customer-admin/support');
      expect(links()['Documentation']).toBe('/customer-admin/documentation');
    });

    it('sends finance and role-less accounts to the customer support pages', () => {
      setup(user(['ROLE_USER', 'ROLE_FINANCE']));
      expect(links()['Support']).toBe('/customer/support');
      expect(links()['Documentation']).toBe('/customer/documentation');
    });

    it('renders no navigation entries and no user footer for a signed-out visitor', () => {
      setup(null);

      expect(Object.keys(links())).toEqual(['Support', 'Documentation']);
      expect(el.querySelector('.sidebar__user')).toBeNull();
    });
  });

  describe('user footer', () => {
    const cases: Array<[string[], string]> = [
      [['ROLE_USER', 'ROLE_CLIENT'], 'Customer'],
      [['ROLE_USER', 'ROLE_CLIENT_ADMIN'], 'Customer Admin'],
      [['ROLE_USER', 'ROLE_USER_CLIENT_AGENT'], 'Agent'],
      [['ROLE_USER', 'ROLE_FINANCE'], 'Finance'],
      [['ROLE_USER', 'ROLE_ADMIN'], 'Admin'],
      [['ROLE_USER'], 'User']
    ];

    for (const [roles, label] of cases) {
      it(`labels ${roles.join(' + ')} as "${label}"`, () => {
        setup(user(roles));

        expect(text('.sidebar__user-name')).toBe('Jane Doe');
        expect(text('.sidebar__user-role')).toBe(label);
      });
    }

    it('shows the most specific role when the account has several', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT', 'ROLE_CLIENT_ADMIN']));

      expect(text('.sidebar__user-role')).toBe('Customer Admin');
    });

    it('falls back to the first name alone, then to the email address', () => {
      setup(user(['ROLE_CLIENT'], { lastName: '' }));
      expect(text('.sidebar__user-name')).toBe('Jane');

      auth.setUser(user(['ROLE_CLIENT'], { firstName: '', lastName: '' }));
      fixture.detectChanges();
      expect(text('.sidebar__user-name')).toBe('jane.doe@example.com');
    });

    it('follows the signed-in user when it changes', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      auth.setUser(user(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT'], { firstName: 'Max', lastName: 'Agent' }));
      fixture.detectChanges();

      expect(text('.sidebar__user-name')).toBe('Max Agent');
      expect(text('.sidebar__user-role')).toBe('Agent');
      expect(links()['My Customers']).toBe('/customer/my-clients');
    });

    it('removes the footer once the user signs out', () => {
      setup(user(['ROLE_USER', 'ROLE_CLIENT']));

      auth.setUser(null);
      fixture.detectChanges();

      expect(el.querySelector('.sidebar__user')).toBeNull();
      expect(links()['Dashboard']).toBeUndefined();
    });
  });

  describe('user menu', () => {
    beforeEach(() => setup(user(['ROLE_USER', 'ROLE_CLIENT'])));

    it('is closed until the user row is clicked', async () => {
      expect(el.querySelector('.sidebar__user-dropdown')).toBeNull();

      await click('.sidebar__user-row');

      const dropdown = el.querySelector('.sidebar__user-dropdown')!;
      expect(dropdown.textContent).toContain('Logout');
      expect(dropdown.textContent).not.toContain('Switch user');
    });

    it('closes again on a second click of the user row', async () => {
      await click('.sidebar__user-row');
      await click('.sidebar__user-row');

      expect(el.querySelector('.sidebar__user-dropdown')).toBeNull();
    });

    it('logs out and navigates to the login page', async () => {
      await click('.sidebar__user-row');
      await click('.sidebar__user-logout');

      expect(auth.logout).toHaveBeenCalledTimes(1);
      expect(router.navigate).toHaveBeenCalledOnceWith(['/login']);
    });

    it('offers no settings entry to a role without a settings page', async () => {
      await click('.sidebar__user-row');

      expect(el.querySelector('.sidebar__user-dropdown')!.textContent).not.toContain('Settings');
    });

    for (const role of ['ROLE_CLIENT_ADMIN', 'ROLE_ADMIN']) {
      it(`opens the settings page of ${role} and closes the menu`, async () => {
        auth.setUser(user(['ROLE_USER', role]));
        await settle();
        await click('.sidebar__user-row');

        const settings = Array.from(el.querySelectorAll<HTMLElement>('.sidebar__user-menu-item'))
          .find(node => node.textContent!.includes('Settings'))!;
        settings.click();
        await settle();

        expect(router.navigate).toHaveBeenCalledOnceWith(['/customer-admin/settings']);
        expect(el.querySelector('.sidebar__user-dropdown')).toBeNull();
        expect(auth.logout).not.toHaveBeenCalled();
      });
    }

    it('closes on a click outside the user area', async () => {
      await click('.sidebar__user-row');

      document.body.click();
      await settle();

      expect(el.querySelector('.sidebar__user-dropdown')).toBeNull();
    });
  });

  describe('collapse state', () => {
    beforeEach(() => setup(user(['ROLE_USER', 'ROLE_CLIENT'])));

    it('toggles the shared SidebarService state from the collapse button', async () => {
      expect(el.querySelector('.sidebar')!.classList).not.toContain('sidebar--collapsed');

      await click('.sidebar__toggle');
      expect(sidebarService.isCollapsed()).toBeTrue();
      expect(el.querySelector('.sidebar')!.classList).toContain('sidebar--collapsed');

      await click('.sidebar__toggle');
      expect(sidebarService.isCollapsed()).toBeFalse();
      expect(el.querySelector('.sidebar')!.classList).not.toContain('sidebar--collapsed');
    });

    it('reflects a collapse triggered elsewhere', async () => {
      sidebarService.toggleSidebar();
      await settle();

      expect(el.querySelector('.sidebar')!.classList).toContain('sidebar--collapsed');
    });

    it('folds and unfolds a section when its header is clicked', async () => {
      sectionHeader('Shop').click();
      await settle();
      expect(links()['All products']).toBeUndefined();
      expect(links()['All orders']).toBe('/customer/orders');

      sectionHeader('Shop').click();
      await settle();
      expect(links()['All products']).toBe('/customer/shop/products');
    });

    it('keeps the entries of a folded section reachable while the sidebar is collapsed', async () => {
      sectionHeader('My Orders').click();
      await settle();
      expect(links()['Drafts']).toBeUndefined();

      sidebarService.toggleSidebar();
      await settle();

      expect(links()['Drafts']).toBe('/customer/orders/drafts');
    });
  });
});
