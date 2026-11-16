import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { LoginModalComponent } from './login-modal.component';

describe('LoginModalComponent', () => {
  let fixture: ComponentFixture<LoginModalComponent>;
  let el: HTMLElement;
  let auth: jasmine.SpyObj<AuthService>;
  let authenticated: boolean;
  let openChanges: boolean[];
  let loginSuccesses: boolean[];

  /** Creates the modal; call inside fakeAsync (template-driven form controls register asynchronously). */
  function setup(inputs: { isOpen?: boolean; allowClose?: boolean; authenticated?: boolean } = {}): void {
    authenticated = inputs.authenticated ?? false;
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['login', 'isAuthenticated']);
    auth.isAuthenticated.and.callFake(() => authenticated);

    TestBed.configureTestingModule({
      imports: [LoginModalComponent],
      providers: [
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth }
      ]
    });
    fixture = TestBed.createComponent(LoginModalComponent);
    el = fixture.nativeElement;
    openChanges = [];
    loginSuccesses = [];
    fixture.componentInstance.isOpenChange.subscribe(v => openChanges.push(v));
    fixture.componentInstance.loginSuccess.subscribe(v => loginSuccesses.push(v));
    fixture.componentRef.setInput('isOpen', inputs.isOpen ?? true);
    fixture.componentRef.setInput('allowClose', inputs.allowClose ?? false);
    render();
  }

  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  function type(name: 'username' | 'password', value: string): void {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function submit(): void {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    render();
  }

  function logIn(username: string, password: string, result: Observable<boolean>): void {
    auth.login.and.returnValue(result);
    type('username', username);
    type('password', password);
    submit();
  }

  function errorText(): string | null {
    return el.querySelector('.error-message')?.textContent?.trim() ?? null;
  }

  function isShown(): boolean {
    return el.querySelector('.modal-overlay') !== null;
  }

  it('is not rendered while closed', fakeAsync(() => {
    setup({ isOpen: false });

    expect(isShown()).toBeFalse();
  }));

  it('is not rendered for a signed-in user, even when asked to open', fakeAsync(() => {
    setup({ isOpen: true, authenticated: true });

    expect(isShown()).toBeFalse();
  }));

  it('shows the login form for a signed-out user', fakeAsync(() => {
    setup();

    expect(isShown()).toBeTrue();
    expect(el.querySelector('.modal-title')!.textContent).toContain('Log in to Reco');
  }));

  it('asks for both fields and sends nothing when the form is empty', fakeAsync(() => {
    setup();

    submit();

    expect(errorText()).toBe('Please enter both email and password');
    expect(auth.login).not.toHaveBeenCalled();
  }));

  it('logs in with the typed user name or e-mail address and password', fakeAsync(() => {
    setup();

    logIn('jane.doe', 'Secret123', of(true));

    expect(auth.login).toHaveBeenCalledOnceWith('jane.doe', 'Secret123');
  }));

  it('announces the login and closes itself after a successful login', fakeAsync(() => {
    setup();

    logIn('jane@example.com', 'Secret123', of(true));

    expect(loginSuccesses).toEqual([true]);
    expect(openChanges).toEqual([false]);
    expect(isShown()).toBeFalse();
  }));

  it('shows "Logging in..." and disables the button while the login is in flight', fakeAsync(() => {
    setup();
    const pendingLogin = new Subject<boolean>();

    logIn('jane@example.com', 'Secret123', pendingLogin);

    const button = el.querySelector<HTMLButtonElement>('.login-button')!;
    expect(button.disabled).toBeTrue();
    expect(button.textContent).toContain('Logging in...');
    expect(loginSuccesses).toEqual([]);
  }));

  it('reports invalid credentials when the login is rejected without an error', fakeAsync(() => {
    setup();

    logIn('jane@example.com', 'wrong', of(false));

    expect(errorText()).toBe('Invalid email or password');
    expect(isShown()).toBeTrue();
    expect(loginSuccesses).toEqual([]);
  }));

  it('reports invalid credentials on a 401', fakeAsync(() => {
    spyOn(console, 'error'); // the failure is logged
    setup();

    logIn('jane@example.com', 'wrong', throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' })));

    expect(errorText()).toBe('Invalid email or password');
  }));

  it('shows the reason given by the auth service, such as an archived company account', fakeAsync(() => {
    spyOn(console, 'error'); // the failure is logged
    setup();
    const reason = 'Your company account has been archived. Please contact support for assistance.';

    logIn('jane@example.com', 'Secret123', throwError(() => new Error(reason)));

    expect(errorText()).toBe(reason);
    expect(isShown()).toBeTrue();
  }));

  it('shows a generic message and stays open when the login request fails', fakeAsync(() => {
    spyOn(console, 'error'); // the failure is logged
    setup();

    logIn('jane@example.com', 'Secret123', throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Server Error' })));

    expect(errorText()).toBe('An error occurred. Please try again.');
    expect(isShown()).toBeTrue();
    expect(el.querySelector<HTMLButtonElement>('.login-button')!.disabled).toBeFalse();
    expect(loginSuccesses).toEqual([]);
  }));

  it('toggles the password between hidden and readable', fakeAsync(() => {
    setup();
    const password = el.querySelector<HTMLInputElement>('input[name="password"]')!;
    expect(password.type).toBe('password');

    el.querySelector<HTMLButtonElement>('.toggle-password')!.click();
    render();

    expect(password.type).toBe('text');
  }));

  it('cannot be dismissed through the backdrop unless closing is allowed', fakeAsync(() => {
    setup({ allowClose: false });

    el.querySelector<HTMLElement>('.modal-overlay')!.click();
    render();

    expect(isShown()).toBeTrue();
    expect(openChanges).toEqual([]);
  }));

  it('closes on a backdrop click when closing is allowed', fakeAsync(() => {
    setup({ allowClose: true });

    el.querySelector<HTMLElement>('.modal-overlay')!.click();
    render();

    expect(isShown()).toBeFalse();
    expect(openChanges).toEqual([false]);
  }));

  it('stays open when the click lands inside the dialog', fakeAsync(() => {
    setup({ allowClose: true });

    el.querySelector<HTMLElement>('.modal-container')!.click();
    render();

    expect(isShown()).toBeTrue();
    expect(openChanges).toEqual([]);
  }));
});
