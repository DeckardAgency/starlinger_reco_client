import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { environment } from '@env/environment';
import { PASSWORD_RULES_HINT } from '@utils/password-policy';
import { RegisterComponent } from './register.component';

const VERIFY_URL = `${environment.apiBaseUrl}/api/user_invitations/verify`;
const COMPLETE_URL = `${environment.apiBaseUrl}/api/user_invitations/complete`;
const INVITATION = { valid: true, email: 'jane@example.com', firstName: 'Jane', lastName: 'Doe' };

describe('RegisterComponent', () => {
  let httpMock: HttpTestingController;
  let router: Router;
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideRouter([{ path: 'register', component: RegisterComponent }])
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => httpMock.verify());

  function open(url: string): void {
    RouterTestingHarness.create(url).then(h => (harness = h));
    tick();
    el = harness.routeNativeElement as HTMLElement;
  }

  /** Opens the page with a valid invitation, ready for the password form. */
  function openForm(invitation: object = INVITATION): void {
    open('/register?token=tok123');
    httpMock.expectOne(VERIFY_URL).flush(invitation);
    harness.detectChanges();
    tick();
    harness.detectChanges();
  }

  function type(name: 'password' | 'repeatPassword', value: string): void {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
  }

  function submit(password: string, repeat = password): void {
    type('password', password);
    type('repeatPassword', repeat);
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
  }

  /** Submits a valid password and returns the open completion request. */
  function submitValid(): TestRequest {
    submit('Secret123');
    return httpMock.expectOne(COMPLETE_URL);
  }

  function errorText(): string | null {
    return el.querySelector('.register-card__error')?.textContent?.trim() ?? null;
  }

  function pageText(): string {
    return el.textContent!.replace(/\s+/g, ' ');
  }

  describe('invitation token', () => {
    it('reports an invalid link without asking the API when the token is missing', fakeAsync(() => {
      open('/register');

      httpMock.expectNone(() => true);
      expect(pageText()).toContain('Invitation link invalid');
      expect(pageText()).toContain('This invitation link is invalid or has expired.');
      expect(el.querySelector('form')).toBeNull();
    }));

    it('verifies the token from the link and shows a checking state meanwhile', fakeAsync(() => {
      open('/register?token=tok123');

      const req = httpMock.expectOne(VERIFY_URL);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ token: 'tok123' });
      expect(pageText()).toContain('Checking your invitation...');
      expect(el.querySelector('form')).toBeNull();
      req.flush(INVITATION);
    }));

    it('sends the token in the request body, never in the URL', fakeAsync(() => {
      open(`/register?token=${encodeURIComponent('a/b c?d')}`);

      const req = httpMock.expectOne(VERIFY_URL);
      expect(req.request.url).not.toContain('a%2Fb');
      expect(req.request.body).toEqual({ token: 'a/b c?d' });
      req.flush(INVITATION);
    }));

    it('reports an invalid link when the API does not know the token or it has expired', fakeAsync(() => {
      open('/register?token=tok123');

      httpMock.expectOne(VERIFY_URL).flush(
        { valid: false, error: 'This invitation link is invalid or has expired.' },
        { status: 404, statusText: 'Not Found' }
      );
      harness.detectChanges();

      expect(pageText()).toContain('Invitation link invalid');
      expect(pageText()).toContain('Please contact your administrator to receive a new invitation.');
      expect(el.querySelector('form')).toBeNull();
    }));

    it('reports an invalid link when the verification cannot be reached', fakeAsync(() => {
      open('/register?token=tok123');

      httpMock.expectOne(VERIFY_URL).error(new ProgressEvent('error'));
      harness.detectChanges();

      expect(pageText()).toContain('Invitation link invalid');
    }));

    it('greets the invitee by name and names the account for a valid token', fakeAsync(() => {
      openForm();

      expect(pageText()).toContain('Welcome, Jane Doe!');
      expect(pageText()).toContain('Choose a password to activate your account jane@example.com.');
      expect(pageText()).toContain(PASSWORD_RULES_HINT);
    }));

    it('greets without a name when the invitation carries none', fakeAsync(() => {
      openForm({ valid: true, email: 'jane@example.com' });

      expect(pageText()).toContain('Welcome!');
    }));
  });

  describe('password rules, checked before anything is sent', () => {
    it('rejects a password shorter than 8 characters', fakeAsync(() => {
      openForm();

      submit('Abc123');

      expect(errorText()).toBe('The password must be at least 8 characters long.');
      httpMock.expectNone(COMPLETE_URL);
    }));

    for (const [weakness, password] of [
      ['no uppercase letter', 'secret123'],
      ['no lowercase letter', 'SECRET123'],
      ['no number', 'SecretSecret']
    ]) {
      it(`rejects a password with ${weakness}`, fakeAsync(() => {
        openForm();

        submit(password);

        expect(errorText()).toBe('The password must contain an uppercase letter, a lowercase letter and a number.');
        httpMock.expectNone(COMPLETE_URL);
      }));
    }

    it('rejects a repeated password that differs', fakeAsync(() => {
      openForm();

      submit('Secret123', 'Secret124');

      expect(errorText()).toBe('Passwords do not match.');
      httpMock.expectNone(COMPLETE_URL);
    }));

    it('clears the error when the user edits a password field', fakeAsync(() => {
      openForm();
      submit('short');
      expect(errorText()).not.toBeNull();

      type('password', 'Secret123');

      expect(errorText()).toBeNull();
    }));
  });

  describe('completing the invitation', () => {
    it('posts the token and the chosen password', fakeAsync(() => {
      openForm();

      const req = submitValid();

      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ token: 'tok123', password: 'Secret123' });
      req.flush({ success: true });
    }));

    it('disables the button and ignores a second submit while the request is in flight', fakeAsync(() => {
      openForm();
      const req = submitValid();

      expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeTrue();
      el.querySelector('form')!.dispatchEvent(new Event('submit'));

      httpMock.expectNone(COMPLETE_URL);
      req.flush({ success: true });
    }));

    it('confirms the account and offers the way to the login page', fakeAsync(() => {
      openForm();
      spyOn(router, 'navigate').and.resolveTo(true);

      submitValid().flush({ success: true });
      harness.detectChanges();

      expect(pageText()).toContain('Account created');
      expect(el.querySelector('form')).toBeNull();

      const goToLogin = Array.from(el.querySelectorAll<HTMLButtonElement>('button'))
        .find(b => b.textContent!.includes('Go to login'))!;
      goToLogin.click();
      expect(router.navigate).toHaveBeenCalledOnceWith(['/login']);
    }));

    it('shows the password rules the backend reports as violated', fakeAsync(() => {
      openForm();

      submitValid().flush(
        { error: 'Password validation failed', details: ['Password is too common.', 'Password must not contain your name.'] },
        { status: 400, statusText: 'Bad Request' }
      );
      harness.detectChanges();

      expect(errorText()).toBe('Password is too common. Password must not contain your name.');
      expect(el.querySelector('form')).not.toBeNull();
      expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeFalse();
    }));

    it('shows the violation messages of a 422 validation response', fakeAsync(() => {
      openForm();

      submitValid().flush(
        { violations: [{ propertyPath: 'password', message: 'This password has been leaked in a data breach.' }] },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      harness.detectChanges();

      expect(errorText()).toBe('This password has been leaked in a data breach.');
    }));

    it('shows the backend message when the account already exists', fakeAsync(() => {
      openForm();

      submitValid().flush(
        { error: 'An account with this email already exists. Please log in or reset your password.' },
        { status: 409, statusText: 'Conflict' }
      );
      harness.detectChanges();

      expect(errorText()).toBe('An account with this email already exists. Please log in or reset your password.');
    }));

    it('shows a generic message when the server cannot be reached', fakeAsync(() => {
      openForm();

      submitValid().error(new ProgressEvent('error'));
      harness.detectChanges();

      expect(errorText()).toBe('Something went wrong. Please try again.');
    }));

    it('lets the user retry after a failure', fakeAsync(() => {
      openForm();
      submitValid().flush({ error: 'Temporary failure' }, { status: 500, statusText: 'Server Error' });
      harness.detectChanges();

      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      httpMock.expectOne(COMPLETE_URL).flush({ success: true });
      harness.detectChanges();

      expect(pageText()).toContain('Account created');
    }));
  });
});
