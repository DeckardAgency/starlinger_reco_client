import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { DEFAULT_RETURN_URL, isSafeReturnUrl } from '@core/auth/return-url';

@Injectable({
  providedIn: 'root'
})
export class LoginModalService {
  private isOpenSubject = new BehaviorSubject<boolean>(false);
  private returnUrl: string | null = null;
  private initialized = false;

  public isOpen$: Observable<boolean> = this.isOpenSubject.asObservable().pipe(
    distinctUntilChanged()
  );

  constructor(private authService: AuthService) {
    // Initialize the modal state based on authentication status
    // This prevents the modal from showing on refresh if already authenticated
    if (!this.initialized) {
      this.initialized = true;
      const isAuthenticated = this.authService.isAuthenticated();
      this.isOpenSubject.next(!isAuthenticated && this.isOpenSubject.value);
    }
  }

  open(): void {
    // Only open if not authenticated
    if (!this.authService.isAuthenticated()) {
      this.isOpenSubject.next(true);
    }
  }

  close(): void {
    this.isOpenSubject.next(false);
  }

  toggle(): void {
    const newState = !this.isOpenSubject.value;
    // Only allow opening if not authenticated
    if (newState && !this.authService.isAuthenticated() || !newState) {
      this.isOpenSubject.next(newState);
    }
  }

  setReturnUrl(url: string): void {
    this.returnUrl = url;
  }

  /** The page to open after login: the stored one when it is a path of this application, else the dashboard. */
  getReturnUrl(): string {
    return isSafeReturnUrl(this.returnUrl) ? this.returnUrl : DEFAULT_RETURN_URL;
  }

  /** Reads the return URL and forgets it, so it is followed once only. */
  takeReturnUrl(): string {
    const url = this.getReturnUrl();
    this.returnUrl = null;
    return url;
  }
}
