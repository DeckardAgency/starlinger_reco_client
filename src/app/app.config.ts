import { ApplicationConfig, inject, provideAppInitializer, provideZoneChangeDetection, Provider } from '@angular/core';
import { provideRouter, withPreloading, NoPreloading } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptorsFromDi, HTTP_INTERCEPTORS } from '@angular/common/http';
import { provideClientHydration, withHttpTransferCacheOptions } from '@angular/platform-browser';
import { routes } from './app.routes';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { AuthInterceptor } from '@core/auth/auth.interceptor';
import { IdleTimeoutService } from '@core/auth/idle-timeout.service';
import { ForClientInterceptor } from '@core/interceptors/for-client.interceptor';

// Order matters: ForClientInterceptor tags product reads with the selected managed
// client (forClient=<id>) so the shop is priced for that client. It runs before the auth
// interceptor, so a request replayed after a token refresh already carries the parameter.
const httpInterceptorProviders: Provider[] = [
  { provide: HTTP_INTERCEPTORS, useClass: ForClientInterceptor, multi: true },
  { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withPreloading(NoPreloading)),
    // Hydration WITHOUT withEventReplay(): the CSP in server.ts is a strict
    // `script-src 'self'` with no nonce mechanism, and event replay injects an inline
    // event-recording script that would be blocked. The hydration state itself is a
    // non-executable <script type="application/json"> block and is CSP-safe.
    provideClientHydration(withHttpTransferCacheOptions({ includePostRequests: false })),
    provideAnimationsAsync(),
    provideHttpClient(
      withFetch(),
      withInterceptorsFromDi()
    ),
    ...httpInterceptorProviders,
    // Automatic logout after inactivity: instantiate the watcher at startup (it only
    // runs in the browser and only while a user is signed in).
    provideAppInitializer(() => { inject(IdleTimeoutService); })
  ]
};
