import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Subject, of, throwError } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { ForgotPasswordComponent } from './forgot-password.component';

describe('ForgotPasswordComponent', () => {
  let fixture: ComponentFixture<ForgotPasswordComponent>;
  let el: HTMLElement;
  let auth: jasmine.SpyObj<AuthService>;
  let router: Router;

  beforeEach(() => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['forgotPassword']);

    TestBed.configureTestingModule({
      imports: [ForgotPasswordComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth }
      ]
    });
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(ForgotPasswordComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  function type(value: string): void {
    const input = el.querySelector<HTMLInputElement>('input[name="username"]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function submit(): void {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  function errorText(): string | null {
    return el.querySelector('.forgot-password-card__error')?.textContent?.trim() ?? null;
  }

  it('asks for the identifier and sends nothing when the field is empty', () => {
    submit();

    expect(errorText()).toBe('Please enter your username or email');
    expect(auth.forgotPassword).not.toHaveBeenCalled();
  });

  it('requests a reset link for the typed e-mail address', () => {
    auth.forgotPassword.and.returnValue(of(undefined));
    type('jane@example.com');

    submit();

    expect(auth.forgotPassword).toHaveBeenCalledOnceWith('jane@example.com');
  });

  it('requests a reset link for a typed user name', () => {
    auth.forgotPassword.and.returnValue(of(undefined));
    type('jane.doe');

    submit();

    expect(auth.forgotPassword).toHaveBeenCalledOnceWith('jane.doe');
  });

  it('shows the same generic confirmation for every accepted request', () => {
    auth.forgotPassword.and.returnValue(of(undefined));
    type('nobody@example.com');

    submit();

    expect(el.querySelector('form')).toBeNull();
    const success = el.querySelector('.forgot-password-card__success')!.textContent!;
    expect(success).toContain('Check your email');
    expect(success).toContain("We've sent password reset instructions to your email address.");
    expect(success).not.toContain('nobody@example.com');
  });

  it('disables the button while the request is in flight', () => {
    const pendingRequest = new Subject<void>();
    auth.forgotPassword.and.returnValue(pendingRequest);
    type('jane@example.com');

    submit();

    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeTrue();
    expect(el.querySelector('.forgot-password-card__success')).toBeNull();
  });

  it('shows a generic error and keeps the form when the request fails', () => {
    spyOn(console, 'error'); // the failure is logged
    auth.forgotPassword.and.returnValue(throwError(() => new HttpErrorResponse({ status: 429, statusText: 'Too Many Requests' })));
    type('jane@example.com');

    submit();

    expect(errorText()).toBe('Something went wrong. Please try again.');
    expect(el.querySelector('form')).not.toBeNull();
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeFalse();
  });

  it('clears the error when the user edits the field', () => {
    submit();
    expect(errorText()).not.toBeNull();

    type('jane@example.com');

    expect(errorText()).toBeNull();
  });

  it('returns to the login page from the confirmation', () => {
    auth.forgotPassword.and.returnValue(of(undefined));
    type('jane@example.com');
    submit();

    Array.from(el.querySelectorAll<HTMLButtonElement>('button'))
      .find(b => b.textContent!.includes('Back to login'))!
      .click();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/login']);
  });
});
