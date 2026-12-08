import { Injectable } from '@angular/core';
import {
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpInterceptor,
  HttpErrorResponse
} from '@angular/common/http';
import { Observable, throwError, BehaviorSubject } from 'rxjs';
import { catchError, filter, take, switchMap, finalize } from 'rxjs/operators';
import { AuthService } from './auth.service';
import { Router } from '@angular/router';
import { TokenRefreshService } from '@services/http/token-refresh.service';

/**
 * Auth is carried by HttpOnly cookies, so this interceptor adds no Bearer
 * header. It (1) sends every request with credentials so the cookies travel, and (2) on a
 * 401 tries a single cookie-based token refresh and replays the request.
 */
@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  /** Pages anonymous visitors may stay on when a 401 ends the (non-)session. */
  private static readonly PUBLIC_ROUTES = ['/login', '/forgot-password', '/reset-password', '/register', '/no-client'];

  private isRefreshing = false;
  private refreshDone: BehaviorSubject<boolean | null> = new BehaviorSubject<boolean | null>(null);

  constructor(
    private authService: AuthService,
    private tokenRefreshService: TokenRefreshService,
    private router: Router
  ) {}

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Always send cookies (auth + refresh) with API requests.
    request = request.clone({ withCredentials: true });

    if (this.isAuthRequest(request) || this.isAnonymousSessionProbe(request)) {
      return next.handle(request);
    }

    return next.handle(request).pipe(
      catchError(error => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          return this.handle401Error(request, next);
        }
        return throwError(() => error);
      })
    );
  }

  private isAuthRequest(request: HttpRequest<unknown>): boolean {
    return request.url.endsWith('/api/login_check') ||
      request.url.endsWith('/api/token/refresh') ||
      request.url.endsWith('/api/token/refresh/logout');
  }

  /**
   * The /api/me check of a visitor with no cached profile. A 401 there simply
   * means "not logged in": there is no session to refresh and none to log out.
   */
  private isAnonymousSessionProbe(request: HttpRequest<unknown>): boolean {
    return request.url.endsWith('/api/me') && !this.authService.isAuthenticated();
  }

  private handle401Error(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!this.isRefreshing) {
      this.isRefreshing = true;
      this.refreshDone.next(null);

      return this.tokenRefreshService.refreshToken().pipe(
        switchMap(() => {
          this.isRefreshing = false;
          this.refreshDone.next(true);
          // Cookie has been rotated by the server; just replay the request.
          return next.handle(request);
        }),
        catchError(err => {
          this.isRefreshing = false;
          this.refreshDone.next(false);
          this.authService.logout();
          // Don't yank anonymous visitors off public pages: the bootstrap
          // /api/me probe 401s there by design (e.g. /register invitation links).
          const url = this.router.url;
          if (!AuthInterceptor.PUBLIC_ROUTES.some(route => url.startsWith(route))) {
            this.router.navigate(['/login']);
          }
          return throwError(() => err);
        }),
        finalize(() => {
          this.isRefreshing = false;
        })
      );
    }

    // A refresh is already in flight: wait for it, then replay.
    return this.refreshDone.pipe(
      filter(done => done !== null),
      take(1),
      switchMap(done => {
        if (done) {
          return next.handle(request);
        }
        return throwError(() => new Error('Session expired'));
      })
    );
  }
}
