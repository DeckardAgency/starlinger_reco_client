import {
  User, USER_ROLES, canShop, getPrimaryRoleLabel, getRoleDisplayName, hasFunctionalRole, hasRole, isClientAgent
} from './auth.model';
import { accountNoticeFor } from '@shared/components/account-notice-banner/account-notice-banner.component';
import { ManagedClientResponse } from '@core/services/http/agent.service';

function managedClient(id: number, hasActiveDeliveryAddress: boolean): ManagedClientResponse {
  return { id, name: `Customer ${id}`, code: `C${id}`, isActive: true, isArchived: false, hasActiveDeliveryAddress };
}

function user(roles: string[], client?: Partial<User['client']>): User {
  return {
    id: 1, email: 'u@example.com', firstName: 'U', lastName: 'Ser', roles,
    client: client ? { '@id': '/api/v1/clients/1', '@type': 'Client', id: 1, name: 'Acme', code: 'AC', isActive: true, isArchived: false, ...client } : undefined
  } as User;
}

describe('auth.model role helpers', () => {
  it('ROLE_USER alone is not a functional role; every real role is', () => {
    expect(hasFunctionalRole(user(['ROLE_USER']))).toBeFalse();
    expect(hasFunctionalRole(user([]))).toBeFalse();
    expect(hasFunctionalRole(null)).toBeFalse();
    for (const role of ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_USER_CLIENT_AGENT', 'ROLE_FINANCE', 'ROLE_ADMIN']) {
      expect(hasFunctionalRole(user([role, 'ROLE_USER']))).withContext(role).toBeTrue();
    }
  });

  it('finance is functional but cannot shop', () => {
    expect(canShop(user(['ROLE_FINANCE', 'ROLE_USER']))).toBeFalse();
  });

  it('labels the most specific functional role, not roles[1]', () => {
    expect(getPrimaryRoleLabel(user(['ROLE_CLIENT', 'ROLE_USER']))).toBe('Customer');
    expect(getPrimaryRoleLabel(user(['ROLE_USER', 'ROLE_CLIENT_ADMIN']))).toBe('Customer Admin');
    expect(getPrimaryRoleLabel(user(['ROLE_USER']))).toBe('User');
  });
});

describe('accountNoticeFor', () => {
  it('warns a role-less account first, then a company without delivery address', () => {
    expect(accountNoticeFor(user(['ROLE_USER'], { hasActiveDeliveryAddress: false }))?.id).toBe('no-role');
    expect(accountNoticeFor(user(['ROLE_CLIENT'], { hasActiveDeliveryAddress: false }))?.id).toBe('no-delivery-address');
  });

  it('stays silent when the flag is missing (older API), true, or the user cannot shop anyway', () => {
    expect(accountNoticeFor(user(['ROLE_CLIENT'], {}))).toBeNull();
    expect(accountNoticeFor(user(['ROLE_CLIENT'], { hasActiveDeliveryAddress: true }))).toBeNull();
    expect(accountNoticeFor(user(['ROLE_FINANCE'], { hasActiveDeliveryAddress: false }))).toBeNull();
    expect(accountNoticeFor(null)).toBeNull();
  });

  it('ignores an agent\'s own missing address (agents never order for their own company)', () => {
    const agent = user(['ROLE_USER_CLIENT_AGENT'], { hasActiveDeliveryAddress: false });
    expect(accountNoticeFor(agent)).toBeNull();
    expect(accountNoticeFor(agent, [])).toBeNull();
    expect(accountNoticeFor(agent, [managedClient(1, true)])).toBeNull();
  });

  it('warns an agent about the customers without a delivery address, naming them', () => {
    const agent = user(['ROLE_USER_CLIENT_AGENT'], { hasActiveDeliveryAddress: true });
    const notice = accountNoticeFor(agent, [managedClient(1, false), managedClient(2, true), managedClient(3, false)]);
    expect(notice?.id).toBe('customers-no-delivery-address');
    expect(notice?.title).toBe('2 of your customers have no delivery address on file.');
    expect(notice?.text).toContain('Customer 1 and Customer 3');

    expect(accountNoticeFor(agent, [managedClient(1, false)])?.title).toBe('1 of your customers has no delivery address on file.');

    const many = [1, 2, 3, 4, 5].map(id => managedClient(id, false));
    expect(accountNoticeFor(agent, many)?.text).toContain('Customer 1, Customer 2, Customer 3 and 2 more');
  });
});

describe('auth.model canShop for every role combination', () => {
  const OPTIONAL_ROLES = ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_USER_CLIENT_AGENT', 'ROLE_FINANCE', 'ROLE_ADMIN'];
  const ORDERING_ROLES = ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_USER_CLIENT_AGENT', 'ROLE_ADMIN'];

  it('allows shopping exactly when the user holds at least one ordering role', () => {
    for (let mask = 0; mask < 2 ** OPTIONAL_ROLES.length; mask++) {
      const roles = ['ROLE_USER', ...OPTIONAL_ROLES.filter((_, bit) => mask & (1 << bit))];
      const expected = roles.some(role => ORDERING_ROLES.includes(role));

      expect(canShop(user(roles))).withContext(roles.join(', ')).toBe(expected);
    }
  });

  it('refuses a missing user, a user without roles and unknown roles', () => {
    expect(canShop(null)).toBeFalse();
    expect(canShop(user([]))).toBeFalse();
    expect(canShop({ id: 1, email: 'u@example.com' } as User)).toBeFalse();
    expect(canShop(user(['ROLE_SUPER_ADMIN', 'ROLE_VIEWER']))).toBeFalse();
  });
});

describe('auth.model remaining helpers', () => {
  it('hasRole matches the exact role only', () => {
    expect(hasRole(user(['ROLE_CLIENT_ADMIN']), USER_ROLES.CLIENT_ADMIN)).toBeTrue();
    expect(hasRole(user(['ROLE_CLIENT_ADMIN']), USER_ROLES.CLIENT)).toBeFalse();
    expect(hasRole(null, USER_ROLES.USER)).toBeFalse();
  });

  it('isClientAgent is true only with the agent role', () => {
    expect(isClientAgent(user(['ROLE_USER_CLIENT_AGENT', 'ROLE_USER']))).toBeTrue();
    expect(isClientAgent(user(['ROLE_CLIENT', 'ROLE_USER']))).toBeFalse();
    expect(isClientAgent(null)).toBeFalse();
  });

  it('names every role and leaves unknown roles as they are', () => {
    expect(getRoleDisplayName('ROLE_USER')).toBe('User');
    expect(getRoleDisplayName('ROLE_CLIENT')).toBe('Customer');
    expect(getRoleDisplayName('ROLE_CLIENT_ADMIN')).toBe('Customer Admin');
    expect(getRoleDisplayName('ROLE_USER_CLIENT_AGENT')).toBe('Agent');
    expect(getRoleDisplayName('ROLE_FINANCE')).toBe('Finance');
    expect(getRoleDisplayName('ROLE_ADMIN')).toBe('Admin');
    expect(getRoleDisplayName('ROLE_OTHER')).toBe('ROLE_OTHER');
  });

  it('labels a user by the most specific role they hold', () => {
    expect(getPrimaryRoleLabel(user(['ROLE_USER', 'ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_ADMIN']))).toBe('Admin');
    expect(getPrimaryRoleLabel(user(['ROLE_CLIENT', 'ROLE_USER_CLIENT_AGENT']))).toBe('Agent');
    expect(getPrimaryRoleLabel(user(['ROLE_FINANCE', 'ROLE_CLIENT']))).toBe('Customer');
    expect(getPrimaryRoleLabel(user(['ROLE_FINANCE', 'ROLE_USER']))).toBe('Finance');
    expect(getPrimaryRoleLabel(null)).toBe('User');
  });
});
