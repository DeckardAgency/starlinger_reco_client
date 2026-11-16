import { User } from '@core/models';
import { navigationFor } from './navigation';

function user(...roles: string[]): User {
  return { id: 1, email: 'u@example.test', firstName: 'U', lastName: 'Ser', roles: ['ROLE_USER', ...roles] };
}

const routes = (u: User | null): string[] => {
  const nav = navigationFor(u);
  return [...nav.top, ...nav.sections.flatMap(s => s.links), ...nav.support].map(link => link.route);
};

describe('navigationFor', () => {
  it('gives a signed-out visitor the support links only', () => {
    const nav = navigationFor(null);

    expect(nav.top).toEqual([]);
    expect(nav.sections).toEqual([]);
    expect(nav.support.map(l => l.route)).toEqual(['/customer/support', '/customer/documentation']);
    expect(nav.settingsRoute).toBeNull();
  });

  it('gives a customer the dashboard, the shop, the orders and the customer support pages', () => {
    expect(routes(user('ROLE_CLIENT'))).toEqual([
      '/customer/dashboard',
      '/customer/shop/products',
      '/customer/orders',
      '/customer/orders/archive',
      '/customer/orders/drafts',
      '/customer/support',
      '/customer/documentation'
    ]);
  });

  it('adds My Customers for a client agent, right after the dashboard', () => {
    expect(navigationFor(user('ROLE_USER_CLIENT_AGENT')).top.map(l => l.route))
      .toEqual(['/customer/dashboard', '/customer/my-clients']);
    expect(navigationFor(user('ROLE_CLIENT')).top.map(l => l.route)).toEqual(['/customer/dashboard']);
  });

  it('offers the shop to ordering roles only', () => {
    const sections = (u: User) => navigationFor(u).sections.map(s => s.key);

    expect(sections(user('ROLE_CLIENT'))).toContain('shop');
    expect(sections(user('ROLE_USER_CLIENT_AGENT'))).toContain('shop');
    expect(sections(user('ROLE_CLIENT_ADMIN'))).toContain('shop');
    expect(sections(user('ROLE_ADMIN'))).toContain('shop');
    expect(sections(user('ROLE_FINANCE'))).toEqual(['orders']);
    expect(sections(user())).toEqual(['orders']);
  });

  it('adds user management for a customer admin only', () => {
    expect(routes(user('ROLE_CLIENT_ADMIN'))).toContain('/customer-admin/users');
    expect(routes(user('ROLE_CLIENT'))).not.toContain('/customer-admin/users');
    expect(routes(user('ROLE_ADMIN'))).not.toContain('/customer-admin/users');
  });

  it('sends customer admins and admins to the customer-admin support pages', () => {
    for (const role of ['ROLE_CLIENT_ADMIN', 'ROLE_ADMIN']) {
      expect(navigationFor(user(role)).support.map(l => l.route))
        .toEqual(['/customer-admin/support', '/customer-admin/documentation']);
    }
  });

  it('knows a settings page for the roles that may open it', () => {
    expect(navigationFor(user('ROLE_CLIENT_ADMIN')).settingsRoute).toBe('/customer-admin/settings');
    expect(navigationFor(user('ROLE_ADMIN')).settingsRoute).toBe('/customer-admin/settings');
    expect(navigationFor(user('ROLE_CLIENT')).settingsRoute).toBeNull();
    expect(navigationFor(user('ROLE_USER_CLIENT_AGENT')).settingsRoute).toBeNull();
  });

  it('links to no page outside this application', () => {
    for (const role of ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_USER_CLIENT_AGENT', 'ROLE_FINANCE', 'ROLE_ADMIN']) {
      expect(routes(user(role)).every(route => /^\/customer(-admin)?\//.test(route))).withContext(role).toBeTrue();
    }
  });

  it('marks the order list as an exact match, so its sub-pages do not highlight it', () => {
    const orders = navigationFor(user('ROLE_CLIENT')).sections.find(s => s.key === 'orders')!;

    expect(orders.links.filter(l => l.exact).map(l => l.route)).toEqual(['/customer/orders']);
  });
});
