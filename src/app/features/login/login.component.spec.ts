import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { LoginModalService } from '@services/login-modal.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let el: HTMLElement;
  let auth: jasmine.SpyObj<AuthService>;
  let router: Router;

  function setup(options: { authenticated?: boolean; returnUrl?: string } = {}): void {
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['login', 'isAuthenticated']);
    auth.isAuthenticated.and.returnValue(options.authenticated ?? false);

    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth }
      ]
    });
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    if (options.returnUrl) {
      // What AuthGuard does before it sends a signed-out visitor to this page.
      TestBed.inject(LoginModalService).setReturnUrl(options.returnUrl);
    }

    fixture = TestBed.createComponent(LoginComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  function type(name: 'username' | 'password', value: string): void {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function submit(): void {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  function logIn(username: string, password: string, result: Observable<boolean>): void {
    auth.login.and.returnValue(result);
    type('username', username);
    type('password', password);
    submit();
  }

  function errorText(): string | null {
    return el.querySelector('.login-card__error')?.textContent?.trim() ?? null;
  }

  function submitButton(): HTMLButtonElement {
    return el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  }

  it('asks for both fields and sends nothing when the form is empty', () => {
    setup();

    submit();

    expect(errorText()).toBe('Please enter both email and password');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('asks for both fields when only the user name is filled in', () => {
    setup();
    type('username', 'jane@example.com');

    submit();

    expect(errorText()).toBe('Please enter both email and password');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('logs in with an e-mail address', () => {
    setup();

    logIn('jane@example.com', 'Secret123', of(true));

    expect(auth.login).toHaveBeenCalledOnceWith('jane@example.com', 'Secret123');
  });

  it('logs in with a user name, passed through unchanged', () => {
    setup();

    logIn('jane.doe', 'Secret123', of(true));

    expect(auth.login).toHaveBeenCalledOnceWith('jane.doe', 'Secret123');
  });

  it('opens the customer dashboard after a successful login', () => {
    setup();

    logIn('jane@example.com', 'Secret123', of(true));

    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/customer/dashboard');
    expect(errorText()).toBeNull();
  });

  it('returns to the page the visitor asked for before the login, query string included', () => {
    setup({ returnUrl: '/customer/shop/checkout?step=2' });

    logIn('jane@example.com', 'Secret123', of(true));

    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/customer/shop/checkout?step=2');
  });

  it('follows the stored page once only', () => {
    setup({ returnUrl: '/customer/orders/42' });
    logIn('jane@example.com', 'Secret123', of(true));

    expect(TestBed.inject(LoginModalService).getReturnUrl()).toBe('/customer/dashboard');
  });

  ['https://evil.example/', '//evil.example/path', '/\\evil.example', 'customer/orders', '/login'].forEach(url => {
    it(`ignores the return URL "${url}" and opens the customer dashboard`, () => {
      setup({ returnUrl: url });

      logIn('jane@example.com', 'Secret123', of(true));

      expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/customer/dashboard');
    });
  });

  it('disables the submit button while the login is in flight', () => {
    setup();
    const pendingLogin = new Subject<boolean>();

    logIn('jane@example.com', 'Secret123', pendingLogin);
    expect(submitButton().disabled).toBeTrue();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    pendingLogin.next(true);
    fixture.detectChanges();
    expect(submitButton().disabled).toBeFalse();
  });

  it('reports invalid credentials when the login is rejected without an error', () => {
    setup();

    logIn('jane@example.com', 'wrong', of(false));

    expect(errorText()).toBe('Invalid email or password');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('reports invalid credentials on a 401, whatever the response body says', () => {
    setup();
    spyOn(console, 'error'); // the failure is logged

    logIn('jane@example.com', 'wrong', throwError(() => new HttpErrorResponse({
      status: 401,
      statusText: 'Unauthorized',
      error: { code: 401, message: 'Invalid credentials.', detail: 'Bad credentials' }
    })));

    expect(errorText()).toBe('Invalid email or password');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(submitButton().disabled).toBeFalse();
  });

  it('shows the reason given by the auth service, such as an archived company account', () => {
    setup();
    spyOn(console, 'error'); // the failure is logged
    const reason = 'Your company account has been archived. Please contact support for assistance.';

    logIn('jane@example.com', 'Secret123', throwError(() => new Error(reason)));

    expect(errorText()).toBe(reason);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('shows the detail of an API problem response, such as a rate limit', () => {
    setup();
    spyOn(console, 'error'); // the failure is logged

    logIn('jane@example.com', 'Secret123', throwError(() => new HttpErrorResponse({
      status: 429,
      statusText: 'Too Many Requests',
      error: { detail: 'Too many login attempts. Please try again in 5 minutes.' }
    })));

    expect(errorText()).toBe('Too many login attempts. Please try again in 5 minutes.');
  });

  it('falls back to a generic message when the error carries no text', () => {
    setup();
    spyOn(console, 'error'); // the failure is logged

    logIn('jane@example.com', 'Secret123', throwError(() => ({ status: 500 })));

    expect(errorText()).toBe('An error occurred. Please try again.');
  });

  it('shows a readable message, not the raw HTTP failure text, when the server cannot be reached', () => {
    setup();
    spyOn(console, 'error'); // the failure is logged

    logIn('jane@example.com', 'Secret123', throwError(() => new HttpErrorResponse({
      status: 0,
      statusText: 'Unknown Error',
      url: '/api/login_check',
      error: new ProgressEvent('error')
    })));

    expect(errorText()).toBe('An error occurred. Please try again.');
  });

  it('shows the same readable message for a server error, whatever its body says', () => {
    setup();
    spyOn(console, 'error'); // the failure is logged

    logIn('jane@example.com', 'Secret123', throwError(() => new HttpErrorResponse({
      status: 503,
      statusText: 'Service Unavailable',
      url: '/api/login_check',
      error: { detail: 'upstream connect error or disconnect/reset before headers' }
    })));

    expect(errorText()).toBe('An error occurred. Please try again.');
  });

  it('clears the error as soon as the user edits a field', () => {
    setup();
    logIn('jane@example.com', 'wrong', of(false));
    expect(errorText()).toBe('Invalid email or password');

    type('password', 'Secret123');

    expect(errorText()).toBeNull();
  });

  it('sends an already signed-in user straight to the customer dashboard', () => {
    setup({ authenticated: true });

    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/customer/dashboard');
  });

  it('stays on the login form for a signed-out visitor', () => {
    setup();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(el.querySelector('form')).not.toBeNull();
  });

  it('links to the password reset request page', () => {
    setup();

    const link = Array.from(el.querySelectorAll('ui-link')).find(l => l.textContent!.includes('Reset password'))!;
    expect(link.getAttribute('routerLink') ?? link.querySelector('a')?.getAttribute('href')).toBe('/forgot-password');
  });
});
