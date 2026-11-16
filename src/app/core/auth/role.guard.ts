import { Injectable } from '@angular/core';
import { Router, ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { USER_ROLES } from '@core/models/auth.model';
import { NotificationService } from '@core/services/notification.service';

/**
 * RoleGuard - Protects routes based on user roles.
 * A signed-in user without the required role is sent to their own start page.
 */
@Injectable({
    providedIn: 'root'
})
export class RoleGuard {
    constructor(
        private authService: AuthService,
        private router: Router,
        private notification: NotificationService,
    ) {}

    canActivate(
        route: ActivatedRouteSnapshot,
        state: RouterStateSnapshot
    ): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
        // Not authenticated? Go to login
        if (!this.authService.isAuthenticated()) {
            return this.router.createUrlTree(['/login']);
        }

        const user = this.authService.getCurrentUser();
        if (!user?.roles) {
            return this.router.createUrlTree(['/login']);
        }

        const requiredRoles: string[] = route.data['roles'] || [USER_ROLES.USER];

        if (requiredRoles.some(role => user.roles.includes(role))) {
            return true;
        }

        // Wrong area: say so and open the user's own start page instead.
        this.notification.warning('You do not have access to that page.');
        return this.getHomeUrlForUser(user.roles);
    }

    /**
     * Get the home URL for a user based on their roles
     */
    getHomeUrlForUser(userRoles: string[]): UrlTree {
        if (userRoles.includes(USER_ROLES.CLIENT_ADMIN)) {
            return this.router.createUrlTree(['/customer-admin/orders']);
        }
        // Client agents hold only ROLE_USER_CLIENT_AGENT (no ROLE_CLIENT) and
        // start from their client hub, where they pick who they're ordering for.
        if (userRoles.includes(USER_ROLES.CLIENT_AGENT)) {
            return this.router.createUrlTree(['/customer/my-clients']);
        }
        // Everyone else, Starlinger admins included: this application has no admin
        // area. The dashboard route decides what an account without webshop access sees.
        return this.router.createUrlTree(['/customer/dashboard']);
    }
}
