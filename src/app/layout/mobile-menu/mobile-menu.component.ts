import { Component, OnInit, ElementRef, HostListener, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule, NavigationEnd } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { MobileMenuService } from '@services/mobile-menu.service';
import { User, getPrimaryRoleLabel } from '@core/models';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { Navigation, navigationFor } from '../navigation';
import { trigger, transition, style, animate, state } from '@angular/animations';
import { filter } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { signal } from '@angular/core';

@Component({
    selector: 'app-mobile-menu',
    standalone: true,
    imports: [CommonModule, RouterModule, IconComponent],
    templateUrl: './mobile-menu.component.html',
    styleUrls: ['./mobile-menu.component.scss'],
    animations: [
        trigger('slideIn', [
            transition(':enter', [
                style({ transform: 'translateX(-100%)' }),
                animate('300ms ease-in-out', style({ transform: 'translateX(0)' }))
            ]),
            transition(':leave', [
                animate('300ms ease-in-out', style({ transform: 'translateX(-100%)' }))
            ])
        ]),
        trigger('fadeIn', [
            transition(':enter', [
                style({ opacity: 0 }),
                animate('300ms ease-in', style({ opacity: 1 }))
            ]),
            transition(':leave', [
                animate('300ms ease-out', style({ opacity: 0 }))
            ])
        ]),
        trigger('expandCollapse', [
            state('void', style({
                height: '0',
                overflow: 'hidden',
                opacity: 0,
                margin: '0'
            })),
            state('*', style({
                height: '*',
                opacity: 1
            })),
            transition('void <=> *', [
                animate('300ms ease-in-out')
            ])
        ])
    ],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MobileMenuComponent implements OnInit {
    isUserDropdownOpen = signal<boolean>(false);
    currentUser: User | null = null;
    userFullName: string = '';
    userRole: string = '';
    userInitials: string = '';
    /** Menu entries of the current user; the same source as the desktop sidebar. */
    navigation: Navigation = navigationFor(null);

    private destroyRef = inject(DestroyRef);

    constructor(
        public authService: AuthService,
        private router: Router,
        private elementRef: ElementRef,
        public mobileMenuService: MobileMenuService,
        private cdr: ChangeDetectorRef
    ) {}

    ngOnInit(): void {
        // Subscribe to user changes
        this.authService.currentUser$.pipe(
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(user => {
            this.currentUser = user;
            this.updateUserDisplay();
            this.cdr.markForCheck();
        });

        // Initialize with current user
        this.currentUser = this.authService.getCurrentUser();
        this.updateUserDisplay();

        // Close menu on navigation and re-render so isRouteActive() bindings stay in sync (OnPush)
        this.router.events
            .pipe(filter(event => event instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.mobileMenuService.close();
                this.cdr.markForCheck();
            });
    }

    @HostListener('document:click', ['$event'])
    clickOutside(event: Event) {
        const mobileMenuElement = this.elementRef.nativeElement.querySelector('.mobile-menu');
        const hamburgerButton = document.querySelector('.top-bar__hamburger');

        if (
            this.mobileMenuService.isOpen() &&
            mobileMenuElement &&
            !mobileMenuElement.contains(event.target) &&
            hamburgerButton &&
            !hamburgerButton.contains(event.target as Node)
        ) {
            this.mobileMenuService.close();
        }
    }

    get isOpen() {
        return this.mobileMenuService.isOpen;
    }

    closeMenu() {
        this.mobileMenuService.close();
    }

    toggleUserDropdown(event: Event) {
        event.stopPropagation();
        this.isUserDropdownOpen.update(value => !value);
    }

    updateUserDisplay(): void {
        this.navigation = navigationFor(this.currentUser);
        if (this.currentUser) {
            if (this.currentUser.firstName && this.currentUser.lastName) {
                this.userFullName = `${this.currentUser.firstName} ${this.currentUser.lastName}`;
                this.userInitials = `${this.currentUser.firstName[0]}${this.currentUser.lastName[0]}`.toUpperCase();
            } else if (this.currentUser.firstName) {
                this.userFullName = this.currentUser.firstName;
                this.userInitials = this.currentUser.firstName[0].toUpperCase();
            } else if (this.currentUser.email) {
                this.userFullName = this.currentUser.email;
                this.userInitials = this.currentUser.email[0].toUpperCase();
            } else {
                this.userFullName = '';
                this.userInitials = '?';
            }

            // Label of the most specific functional role, never the base ROLE_USER.
            this.userRole = getPrimaryRoleLabel(this.currentUser);
        }
    }

    logout(): void {
        this.authService.logout();
        this.router.navigate(['/login']);
        this.closeMenu();
    }
}
