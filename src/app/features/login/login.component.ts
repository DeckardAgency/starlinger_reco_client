import { Component, ChangeDetectionStrategy, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '@core/auth/auth.service';
import { animate, style, transition, trigger } from '@angular/animations';
import { LoggerService, ScopedLogger } from '@services/logger.service';
import { LoginModalService } from '@services/login-modal.service';
import { resolveLoginError } from '@core/auth/login-error';
import { InputComponent, ButtonComponent, CheckboxComponent, LinkComponent } from '@app/ui-kit';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    InputComponent,
    ButtonComponent,
    CheckboxComponent,
    LinkComponent
  ],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    trigger('fadeAnimation', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-10px)' }),
        animate('300ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ])
  ]
})
export class LoginComponent {
  usernameValue = '';
  passwordValue = '';
  errorMessage = signal('');
  isLoading = signal(false);
  rememberMe = signal(false);

  private logger!: ScopedLogger;

  constructor(
    private authService: AuthService,
    private router: Router,
    private loggerService: LoggerService,
    private loginModalService: LoginModalService
  ) {
    this.logger = this.loggerService.createLogger('LoginComponent');

    // If already authenticated, go to home
    if (this.authService.isAuthenticated()) {
      this.navigateToHome();
    }
  }

  onUsernameChange(value: string): void {
    this.usernameValue = value;
    if (this.errorMessage()) this.errorMessage.set('');
  }

  onPasswordChange(value: string): void {
    this.passwordValue = value;
    if (this.errorMessage()) this.errorMessage.set('');
  }

  onRememberMeChange(value: boolean): void {
    this.rememberMe.set(value);
  }

  onSubmit(): void {
    if (!this.usernameValue || !this.passwordValue) {
      this.errorMessage.set('Please enter both email and password');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');

    this.authService.login(this.usernameValue, this.passwordValue).subscribe({
      next: (success) => {
        this.isLoading.set(false);
        if (success) {
          this.navigateToHome();
        } else {
          this.errorMessage.set('Invalid email or password');
        }
      },
      error: (error) => {
        this.isLoading.set(false);
        this.errorMessage.set(resolveLoginError(error));
        this.logger.error('Login error', error);
      }
    });
  }

  /**
   * Open the page the user asked for before being sent to the login page (stored
   * by AuthGuard), or the customer dashboard when there is none.
   */
  private navigateToHome(): void {
    this.router.navigateByUrl(this.loginModalService.takeReturnUrl());
  }
}
