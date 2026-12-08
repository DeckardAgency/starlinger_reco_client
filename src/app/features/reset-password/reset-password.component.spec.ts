import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { environment } from '@env/environment';
import { PASSWORD_RULES_HINT } from '@utils/password-policy';
import { ResetPasswordComponent } from './reset-password.component';

const VALIDATE_URL = `${environment.apiBaseUrl}/api/auth/validate-reset-token`;
const RESET_URL = `${environment.apiBaseUrl}/api/auth/reset-password`;

describe('ResetPasswordComponent', () => {
  let httpMock: HttpTestingController;
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideRouter([{ path: 'reset-password', component: ResetPasswordComponent }])
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function open(url: string): void {
    RouterTestingHarness.create(url).then(h => (harness = h));
    tick();
    el = harness.routeNativeElement as HTMLElement;
  }

  /** Opens the page with a valid token, ready for the password form. */
  function openForm(): void {
    open('/reset-password?token=tok123');
    httpMock.expectOne(VALIDATE_URL).flush({ valid: true, expiresAt: '2026-03-05T13:00:00+00:00' });
    harness.detectChanges();
    tick();
    harness.detectChanges();
  }

  function type(name: 'newPassword' | 'repeatPassword', value: string): void {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
  }

  function submit(password: string, repeat = password): void {
    type('newPassword', password);
    type('repeatPassword', repeat);
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
  }

  function submitValid(): TestRequest {
    submit('Secret123');
    return httpMock.expectOne(RESET_URL);
  }

  function errorText(): string | null {
    return el.querySelector('.reset-password-card__error')?.textContent?.trim() ?? null;
  }

  function pageText(): string {
    return el.textContent!.replace(/\s+/g, ' ');
  }

  describe('reset token', () => {
    it('reports a dead link without asking the API when the token is missing', fakeAsync(() => {
      open('/reset-password');

      httpMock.expectNone(() => true);
      expect(pageText()).toContain('This link is no longer valid');
      expect(pageText()).toContain('Request a new link');
      expect(el.querySelector('form')).toBeNull();
    }));

    it('validates the token from the link and shows a checking state meanwhile', fakeAsync(() => {
      open('/reset-password?token=tok123');

      const req = httpMock.expectOne(VALIDATE_URL);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ token: 'tok123' });
      expect(pageText()).toContain('Checking your link...');
      expect(el.querySelector('form')).toBeNull();
      req.flush({ valid: true });
    }));

    it('sends the token in the request body, never in the URL', fakeAsync(() => {
      open(`/reset-password?token=${encodeURIComponent('a/b c?d')}`);

      const req = httpMock.expectOne(VALIDATE_URL);
      expect(req.request.url).not.toContain('a%2Fb');
      expect(req.request.body).toEqual({ token: 'a/b c?d' });
      req.flush({ valid: true });
    }));

    it('reports a dead link when the API answers that the token is invalid or expired', fakeAsync(() => {
      open('/reset-password?token=tok123');

      httpMock.expectOne(VALIDATE_URL).flush({ valid: false, error: 'Invalid or expired token' });
      harness.detectChanges();

      expect(pageText()).toContain('This link is no longer valid');
      expect(pageText()).toContain('The password reset link is invalid or has expired. Request a new one and try again.');
      expect(el.querySelector('form')).toBeNull();
    }));

    it('reports a dead link when the validation request fails', fakeAsync(() => {
      open('/reset-password?token=tok123');

      httpMock.expectOne(VALIDATE_URL).flush(null, { status: 500, statusText: 'Server Error' });
      harness.detectChanges();

      expect(pageText()).toContain('This link is no longer valid');
    }));

    it('shows the password form with the password rules for a valid token', fakeAsync(() => {
      openForm();

      expect(pageText()).toContain('Choose a new password');
      expect(el.querySelector('.reset-password-card__rules')!.textContent!.trim()).toBe(PASSWORD_RULES_HINT);
    }));
  });

  describe('password rules, checked before anything is sent', () => {
    it('rejects a password shorter than 8 characters', fakeAsync(() => {
      openForm();

      submit('Abc123');

      expect(errorText()).toBe('The password must be at least 8 characters long.');
      httpMock.expectNone(RESET_URL);
    }));

    it('rejects a password without an uppercase letter', fakeAsync(() => {
      openForm();

      submit('lowercase-only-9!');

      expect(errorText()).toBe('The password must contain an uppercase letter, a lowercase letter and a number.');
      httpMock.expectNone(RESET_URL);
    }));

    it('rejects a repeated password that differs', fakeAsync(() => {
      openForm();

      submit('Secret123', 'Secret124');

      expect(errorText()).toBe('The passwords do not match.');
      httpMock.expectNone(RESET_URL);
    }));

    it('clears the error when the user edits a password field', fakeAsync(() => {
      openForm();
      submit('short');
      expect(errorText()).not.toBeNull();

      type('newPassword', 'Secret123');

      expect(errorText()).toBeNull();
    }));
  });

  describe('setting the new password', () => {
    it('posts the token and the new password', fakeAsync(() => {
      openForm();

      const req = submitValid();

      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ token: 'tok123', newPassword: 'Secret123' });
      req.flush({ success: true });
    }));

    it('disables the button and ignores a second submit while the request is in flight', fakeAsync(() => {
      openForm();
      const req = submitValid();

      expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeTrue();
      el.querySelector('form')!.dispatchEvent(new Event('submit'));

      httpMock.expectNone(RESET_URL);
      req.flush({ success: true });
    }));

    it('confirms the change and points back to the login page', fakeAsync(() => {
      openForm();

      submitValid().flush({ success: true });
      harness.detectChanges();

      expect(pageText()).toContain('Password changed');
      expect(pageText()).toContain('You can now sign in with it.');
      expect(el.querySelector('form')).toBeNull();
      expect(el.querySelector('ui-button[routerLink="/login"]')).not.toBeNull();
    }));

    it('switches to the dead-link page when the token expired between page load and submit', fakeAsync(() => {
      openForm();

      submitValid().flush({ error: 'Invalid or expired token' }, { status: 400, statusText: 'Bad Request' });
      harness.detectChanges();

      expect(pageText()).toContain('This link is no longer valid');
      expect(el.querySelector('form')).toBeNull();
    }));

    it('shows the password rules the backend reports as violated and keeps the form', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      openForm();

      submitValid().flush(
        { error: 'Password validation failed', details: ['Password must contain at least one uppercase letter'] },
        { status: 400, statusText: 'Bad Request' }
      );
      harness.detectChanges();

      expect(errorText()).toBe('Password must contain at least one uppercase letter');
      expect(el.querySelector('form')).not.toBeNull();
      expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeFalse();
    }));

    it('shows the violation messages of a 422 validation response', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      openForm();

      submitValid().flush(
        { violations: [{ propertyPath: 'newPassword', message: 'This password was used before.' }] },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      harness.detectChanges();

      expect(errorText()).toBe('This password was used before.');
    }));

    it('shows a fallback message when the server cannot be reached', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      openForm();

      submitValid().error(new ProgressEvent('error'));
      harness.detectChanges();

      expect(errorText()).toBe('Could not change the password. The link may have expired - request a new one.');
    }));
  });
});
