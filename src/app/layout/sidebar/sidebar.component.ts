import { Component, signal, OnInit, OnDestroy, ElementRef, HostListener, HostBinding, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule, NavigationEnd } from '@angular/router';
import { SidebarService } from '@services/sidebar.service';
import { AuthService } from '@core/auth/auth.service';
import { User, getPrimaryRoleLabel } from '@core/models';
import { trigger, transition, style, animate, state } from '@angular/animations';
import { filter, takeUntil } from 'rxjs/operators';
import { Navigation, NavSection, navigationFor } from '../navigation';
import { Subject } from 'rxjs';

type SectionKey = NavSection['key'];

@Component({
    selector: 'app-sidebar',
    imports: [CommonModule, RouterModule],
    templateUrl: './sidebar.component.html',
    styleUrls: ['./sidebar.component.scss'],
    animations: [
        trigger('fadeInOut', [
            transition(':enter', [
                style({ opacity: 0 }),
                animate('200ms ease-in', style({ opacity: 1 }))
            ]),
            transition(':leave', [
                animate('200ms ease-out', style({ opacity: 0 }))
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
                animate('200ms ease-in-out')
            ])
        ])
    ],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class SidebarComponent implements OnInit, OnDestroy {
  // Disable animations when sidebar is collapsed
  @HostBinding('@.disabled')
  get animationsDisabled(): boolean {
    return this.sidebarService.isCollapsed();
  }

  isUserDropdownOpen = signal<boolean>(false);
  currentUser: User | null = null;
  userFullName: string = '';
  userRole: string = '';
  userInitials: string = '';
  /** Menu entries of the current user; shared with the mobile menu. */
  navigation: Navigation = navigationFor(null);
  private destroy$ = new Subject<void>();

  // Section expansion states - all expanded by default
  private expandedSections = signal<Set<SectionKey>>(new Set<SectionKey>(['shop', 'orders', 'users']));

  constructor(
    private sidebarService: SidebarService,
    public authService: AuthService,
    private router: Router,
    private elementRef: ElementRef,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    // Subscribe to user changes
    this.authService.currentUser$.pipe(
      takeUntil(this.destroy$)
    ).subscribe(user => {
      this.currentUser = user;
      this.updateUserDisplay();
      this.cdr.markForCheck();
    });

    // Re-render on navigation so isRouteActive() bindings stay in sync (OnPush)
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntil(this.destroy$)
    ).subscribe(() => {
      this.cdr.markForCheck();
    });

    // Initialize with current user
    this.currentUser = this.authService.getCurrentUser();
    this.updateUserDisplay();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  @HostListener('document:click', ['$event'])
  clickOutside(event: Event) {
    // Check if the click was outside the user dropdown area
    const userElement = this.elementRef.nativeElement.querySelector('.sidebar__user');
    if (
      this.isUserDropdownOpen() &&
      userElement &&
      !userElement.contains(event.target)
    ) {
      this.isUserDropdownOpen.set(false);
    }
  }

  toggleSection(section: SectionKey): void {
    this.expandedSections.update(sections => {
      const newSections = new Set(sections);
      if (newSections.has(section)) {
        newSections.delete(section);
      } else {
        newSections.add(section);
      }
      return newSections;
    });
  }

  isSectionExpanded(section: SectionKey): boolean {
    return this.expandedSections().has(section);
  }

  toggleUserDropdown(event: Event) {
    // Stop event propagation to prevent the document click handler from firing immediately
    event.stopPropagation();
    this.isUserDropdownOpen.update(value => !value);
  }

  updateUserDisplay(): void {
    this.navigation = navigationFor(this.currentUser);
    if (this.currentUser) {
      // Set the user full name
      if (this.currentUser.firstName && this.currentUser.lastName) {
        this.userFullName = `${this.currentUser.firstName} ${this.currentUser.lastName}`;
        // Generate initials from name (first letter of first and last name)
        this.userInitials = `${this.currentUser.firstName[0]}${this.currentUser.lastName[0]}`.toUpperCase();
      } else if (this.currentUser.firstName) {
        this.userFullName = this.currentUser.firstName;
        this.userInitials = this.currentUser.firstName[0].toUpperCase();
      } else if (this.currentUser.email) {
        this.userFullName = this.currentUser.email;
        this.userInitials = this.currentUser.email[0].toUpperCase();
      }

      // Label of the most specific functional role, never the base ROLE_USER.
      this.userRole = getPrimaryRoleLabel(this.currentUser);
    }
  }

  get isCollapsed() {
    return this.sidebarService.isCollapsed;
  }

  toggleSidebar(): void {
    this.sidebarService.toggleSidebar();
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  isRouteActive(basePath: string): boolean {
    return this.router.url.includes(`/${basePath}`);
  }

  /** Switching users is not implemented yet: the menu entry only closes the menu. */
  switchUser(): void {
    this.isUserDropdownOpen.set(false);
  }

  /**
   * Navigate to customer settings page
   */
  navigateToCustomerSettings(): void {
    this.router.navigate(['/customer/settings']);
    this.isUserDropdownOpen.set(false);
  }
}
