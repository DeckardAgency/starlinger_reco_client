import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { RoleGuard } from './role.guard';
import { AuthService } from './auth.service';
import { User } from '@core/models/auth.model';
import { NotificationService } from '@core/services/notification.service';

describe('RoleGuard', () => {
  let guard: RoleGuard;
  let router: Router;
  let notification: jasmine.SpyObj<NotificationService>;
  const state = { url: '/customer-admin/orders' } as RouterStateSnapshot;

  function setup(roles: string[] | null, authenticated = true): void {
    const user = roles ? ({ id: 1, email: 'u@example.test', firstName: 'U', lastName: 'Ser', roles } as User) : null;
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['warning']);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NotificationService, useValue: notification },
        {
          provide: AuthService,
          useValue: { isAuthenticated: () => authenticated, getCurrentUser: () => user }
        }
      ]
    });
    guard = TestBed.inject(RoleGuard);
    router = TestBed.inject(Router);
  }

  function routeFor(roles?: string[]): ActivatedRouteSnapshot {
    return { data: roles ? { roles } : {} } as unknown as ActivatedRouteSnapshot;
  }

  /** Runs the guard and returns `true` or the URL it redirects to. */
  function outcome(required?: string[]): true | string {
    const result = guard.canActivate(routeFor(required), state);
    return result === true ? true : router.serializeUrl(result as UrlTree);
  }

  it('sends a signed-out visitor to /login', () => {
    setup(['ROLE_CLIENT_ADMIN'], false);
    expect(outcome(['ROLE_CLIENT_ADMIN'])).toBe('/login');
    expect(notification.warning).not.toHaveBeenCalled();
  });

  it('sends a session without a user to /login', () => {
    setup(null);
    expect(outcome(['ROLE_CLIENT_ADMIN'])).toBe('/login');
    expect(notification.warning).not.toHaveBeenCalled();
  });

  it('allows a user who holds one of the required roles', () => {
    setup(['ROLE_USER', 'ROLE_CLIENT_ADMIN']);
    expect(outcome(['ROLE_CLIENT_ADMIN', 'ROLE_ADMIN'])).toBeTrue();
    expect(notification.warning).not.toHaveBeenCalled();
  });

  it('requires only ROLE_USER when the route defines no roles', () => {
    setup(['ROLE_USER']);
    expect(outcome()).toBeTrue();
  });

  const homes: [string, string[], string][] = [
    ['a customer admin', ['ROLE_CLIENT_ADMIN', 'ROLE_CLIENT', 'ROLE_USER'], '/customer-admin/orders'],
    ['an agent', ['ROLE_USER_CLIENT_AGENT', 'ROLE_USER'], '/customer/my-clients'],
    ['an agent who is also a customer', ['ROLE_CLIENT', 'ROLE_USER_CLIENT_AGENT'], '/customer/my-clients'],
    ['a customer', ['ROLE_CLIENT', 'ROLE_USER'], '/customer/dashboard'],
    // This application has no admin area: /admin/* only redirects to the login page.
    ['a Starlinger admin', ['ROLE_ADMIN', 'ROLE_USER'], '/customer/dashboard'],
    // The dashboard route (AuthGuard) decides what accounts without webshop access see.
    ['a finance user', ['ROLE_FINANCE', 'ROLE_USER'], '/customer/dashboard'],
    ['a user without a functional role', ['ROLE_USER'], '/customer/dashboard']
  ];

  homes.forEach(([who, roles, home]) => {
    it(`redirects ${who} without the required role to ${home}`, () => {
      setup(roles);
      expect(outcome(['ROLE_MISSING'])).toBe(home);
      expect(notification.warning).toHaveBeenCalledOnceWith('You do not have access to that page.');
    });
  });
});
