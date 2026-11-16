import { TestBed } from '@angular/core/testing';
import { AuthService } from '@core/auth/auth.service';
import { LoginModalService } from './login-modal.service';

describe('LoginModalService', () => {
  let service: LoginModalService;
  let authSpy: jasmine.SpyObj<AuthService>;
  let states: boolean[];

  function setup(isAuthenticated: boolean): void {
    authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['isAuthenticated']);
    authSpy.isAuthenticated.and.returnValue(isAuthenticated);

    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: authSpy }],
    });
    service = TestBed.inject(LoginModalService);
    states = [];
    service.isOpen$.subscribe(open => states.push(open));
  }

  it('starts closed for an anonymous visitor', () => {
    setup(false);

    expect(states).toEqual([false]);
  });

  it('starts closed for a signed-in user', () => {
    setup(true);

    expect(states).toEqual([false]);
  });

  describe('open', () => {
    it('opens the modal for an anonymous visitor', () => {
      setup(false);

      service.open();

      expect(states).toEqual([false, true]);
    });

    it('keeps the modal closed for a signed-in user', () => {
      setup(true);

      service.open();

      expect(states).toEqual([false]);
    });

    it('does not emit again when the modal is already open', () => {
      setup(false);

      service.open();
      service.open();

      expect(states).toEqual([false, true]);
    });
  });

  describe('close', () => {
    it('closes an open modal', () => {
      setup(false);
      service.open();

      service.close();

      expect(states).toEqual([false, true, false]);
    });

    it('closes the modal after the user has signed in', () => {
      setup(false);
      service.open();
      authSpy.isAuthenticated.and.returnValue(true);

      service.close();

      expect(states).toEqual([false, true, false]);
    });
  });

  describe('toggle', () => {
    it('opens and closes the modal in turn for an anonymous visitor', () => {
      setup(false);

      service.toggle();
      service.toggle();

      expect(states).toEqual([false, true, false]);
    });

    it('does not open the modal for a signed-in user', () => {
      setup(true);

      service.toggle();

      expect(states).toEqual([false]);
    });

    it('closes an open modal after the user has signed in', () => {
      setup(false);
      service.open();
      authSpy.isAuthenticated.and.returnValue(true);

      service.toggle();

      expect(states).toEqual([false, true, false]);
    });
  });

  describe('return URL', () => {
    it('is the customer dashboard by default', () => {
      setup(false);

      expect(service.getReturnUrl()).toBe('/customer/dashboard');
    });

    ['https://evil.example/', '//evil.example', '/\\evil.example', 'relative/path', '', '/login', '/login?x=1'].forEach(url => {
      it(`falls back to the customer dashboard for "${url}"`, () => {
        setup(false);

        service.setReturnUrl(url);

        expect(service.getReturnUrl()).toBe('/customer/dashboard');
      });
    });

    it('is forgotten once it has been taken', () => {
      setup(false);
      service.setReturnUrl('/customer/orders/42');

      expect(service.takeReturnUrl()).toBe('/customer/orders/42');
      expect(service.takeReturnUrl()).toBe('/customer/dashboard');
    });

    it('is the URL that was set last', () => {
      setup(false);

      service.setReturnUrl('/customer/shop/cart');
      service.setReturnUrl('/customer/shop/checkout?step=2');

      expect(service.getReturnUrl()).toBe('/customer/shop/checkout?step=2');
    });

    it('survives opening and closing the modal', () => {
      setup(false);
      service.setReturnUrl('/customer/orders');

      service.open();
      service.close();

      expect(service.getReturnUrl()).toBe('/customer/orders');
    });
  });
});
