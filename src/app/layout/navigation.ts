import { User, USER_ROLES, canShop, hasRole } from '@core/models/auth.model';

export type NavIcon =
  | 'home' | 'users' | 'store' | 'package' | 'folder'
  | 'file-warning' | 'file-check' | 'file-pen' | 'life-buoy' | 'book-open';

export interface NavLink {
  label: string;
  route: string;
  icon: NavIcon;
  /** Active only on exactly this URL (a list whose sub-pages are entries of their own). */
  exact?: boolean;
}

export interface NavSection {
  key: 'shop' | 'orders' | 'users';
  label: string;
  icon: NavIcon;
  links: NavLink[];
}

export interface Navigation {
  /** Entries above the sections. */
  top: NavLink[];
  sections: NavSection[];
  support: NavLink[];
  /** The settings page of this user, or null when the role has none. */
  settingsRoute: string | null;
}

/**
 * The menu of a user. The desktop sidebar and the mobile menu both render this,
 * so a role sees the same entries on every screen size.
 */
export function navigationFor(user: User | null): Navigation {
  const isCompanyAdmin = hasRole(user, USER_ROLES.CLIENT_ADMIN);
  // Starlinger admins and company admins use the customer-admin area.
  const adminArea = isCompanyAdmin || hasRole(user, USER_ROLES.ADMIN);
  const supportBase = adminArea ? '/customer-admin' : '/customer';
  const support: NavLink[] = [
    { label: 'Support', route: `${supportBase}/support`, icon: 'life-buoy' },
    { label: 'Documentation', route: `${supportBase}/documentation`, icon: 'book-open' }
  ];

  if (!user) {
    return { top: [], sections: [], support, settingsRoute: null };
  }

  const top: NavLink[] = [{ label: 'Dashboard', route: '/customer/dashboard', icon: 'home' }];
  if (hasRole(user, USER_ROLES.CLIENT_AGENT)) {
    top.push({ label: 'My Customers', route: '/customer/my-clients', icon: 'users' });
  }

  const sections: NavSection[] = [];
  if (canShop(user)) {
    sections.push({
      key: 'shop',
      label: 'Shop',
      icon: 'store',
      links: [{ label: 'All products', route: '/customer/shop/products', icon: 'package' }]
    });
  }
  sections.push({
    key: 'orders',
    label: 'My Orders',
    icon: 'folder',
    links: [
      { label: 'All orders', route: '/customer/orders', icon: 'file-warning', exact: true },
      { label: 'Archive', route: '/customer/orders/archive', icon: 'file-check' },
      { label: 'Drafts', route: '/customer/orders/drafts', icon: 'file-pen' }
    ]
  });
  if (isCompanyAdmin) {
    sections.push({
      key: 'users',
      label: 'User hub',
      icon: 'users',
      links: [{ label: 'Users', route: '/customer-admin/users', icon: 'users' }]
    });
  }

  return { top, sections, support, settingsRoute: adminArea ? '/customer-admin/settings' : null };
}
