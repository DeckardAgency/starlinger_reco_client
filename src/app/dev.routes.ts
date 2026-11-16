import { Routes } from '@angular/router';
import { AuthGuard } from '@core/auth/auth.guard';

/**
 * Routes of the development build only. angular.json replaces this file with
 * dev.routes.prod.ts for the `production` and `staging` configurations, so the component
 * showcase is not part of a deployed bundle and /ui-kit falls through to the 404 route.
 */
export const devRoutes: Routes = [
  {
    path: 'ui-kit',
    loadComponent: () => import('@features/ui-kit-docs/ui-kit-docs.component').then(m => m.UiKitDocsComponent),
    canActivate: [AuthGuard],
    title: 'Reco | UI Kit'
  }
];
