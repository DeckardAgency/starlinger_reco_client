import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { NoClientComponent } from './no-client.component';

describe('NoClientComponent', () => {
  let fixture: ComponentFixture<NoClientComponent>;
  let el: HTMLElement;
  let auth: jasmine.SpyObj<AuthService>;
  let router: Router;

  beforeEach(() => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['logout']);

    TestBed.configureTestingModule({
      imports: [NoClientComponent],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }]
    });
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(NoClientComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('explains that the account is not assigned to a company yet', () => {
    expect(el.querySelector('h1')!.textContent!.trim()).toBe('Account Not Configured');
    expect(el.querySelector('.no-client__message')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      'Your account has not been assigned to a client yet. Please contact your administrator to complete your account setup.'
    );
  });

  it('does not sign the user out on its own', () => {
    expect(auth.logout).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('signs the user out and returns to the start page on "Log out"', () => {
    el.querySelector<HTMLButtonElement>('.no-client__button')!.click();

    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/']);
  });
});
