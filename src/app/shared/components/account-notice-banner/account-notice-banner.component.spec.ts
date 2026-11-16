import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { User } from '@core/models';
import { USER_ROLES } from '@core/models/auth.model';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { AccountNoticeBannerComponent } from './account-notice-banner.component';

const MANAGED_CLIENTS_URL = `${environment.apiBaseUrl}${environment.apiPath}/agent/managed-clients`;

function user(roles: string[], hasActiveDeliveryAddress?: boolean): User {
  return {
    id: 7,
    email: 'jane@example.com',
    roles,
    firstName: 'Jane',
    lastName: 'Doe',
    client: {
      '@id': '/api/v1/clients/3', '@type': 'Client', id: 3, name: 'Acme GmbH', code: 'ACME',
      isActive: true, isArchived: false, hasActiveDeliveryAddress
    }
  };
}

function managed(id: number, name: string, hasActiveDeliveryAddress: boolean): ManagedClientResponse {
  return { id, name, code: `C${id}`, isActive: true, isArchived: false, hasActiveDeliveryAddress };
}

const NO_ROLE_USER = user([USER_ROLES.USER], true);
const CUSTOMER_WITHOUT_ADDRESS = user([USER_ROLES.USER, USER_ROLES.CLIENT], false);
const CUSTOMER = user([USER_ROLES.USER, USER_ROLES.CLIENT], true);
const AGENT = user([USER_ROLES.USER, USER_ROLES.CLIENT_AGENT], false);

describe('AccountNoticeBannerComponent', () => {
  let fixture: ComponentFixture<AccountNoticeBannerComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let currentUser$: BehaviorSubject<User | null>;

  function setup(initialUser: User | null): void {
    currentUser$ = new BehaviorSubject<User | null>(initialUser);
    const auth = { currentUser$, getCurrentUser: () => currentUser$.value };

    TestBed.configureTestingModule({
      imports: [AccountNoticeBannerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AccountNoticeBannerComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  function answerManagedClients(clients: ManagedClientResponse[]): void {
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush({ member: clients, totalItems: clients.length });
    fixture.detectChanges();
  }

  function signIn(next: User | null): void {
    currentUser$.next(next);
    fixture.detectChanges();
  }

  function title(): string | null {
    return el.querySelector('.account-notice strong')?.textContent?.trim() ?? null;
  }

  function noticeText(): string {
    return el.querySelector('.account-notice__text')!.textContent!.replace(/\s+/g, ' ').trim();
  }

  function dismiss(): void {
    el.querySelector<HTMLButtonElement>('.account-notice__close')!.click();
    fixture.detectChanges();
  }

  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
  });

  it('renders nothing for a signed-out visitor', () => {
    setup(null);

    expect(el.querySelector('.account-notice')).toBeNull();
  });

  it('renders nothing for a customer whose company has a delivery address', () => {
    setup(CUSTOMER);

    expect(el.querySelector('.account-notice')).toBeNull();
  });

  it('asks for the managed customers only for agents', () => {
    setup(CUSTOMER_WITHOUT_ADDRESS);

    httpMock.expectNone(MANAGED_CLIENTS_URL);
    expect(title()).not.toBeNull();
  });

  it('tells a user without a webshop role why nothing can be ordered', () => {
    setup(NO_ROLE_USER);

    expect(el.querySelector('.account-notice')!.getAttribute('role')).toBe('status');
    expect(title()).toBe('Your account has no webshop role yet.');
    expect(noticeText()).toContain('until your administrator assigns a role to your account.');
  });

  it('tells a customer that the company has no delivery address', () => {
    setup(CUSTOMER_WITHOUT_ADDRESS);

    expect(title()).toBe('Your company has no delivery address on file.');
    expect(noticeText()).toContain("orders can't be placed until your Starlinger contact adds one.");
  });

  describe('for an agent', () => {
    it('ignores the missing address of the own company while the customers are loading', () => {
      setup(AGENT);

      expect(el.querySelector('.account-notice')).toBeNull();
      answerManagedClients([]);
    });

    it('names the customers that have no delivery address', () => {
      setup(AGENT);

      answerManagedClients([managed(1, 'Beta GmbH', false), managed(2, 'Gamma AG', true), managed(3, 'Delta Ltd', false)]);

      expect(title()).toBe('2 of your customers have no delivery address on file.');
      expect(noticeText()).toContain("Orders for Beta GmbH and Delta Ltd can't be placed until your Starlinger contact adds one.");
    });

    it('renders nothing when every customer has a delivery address', () => {
      setup(AGENT);

      answerManagedClients([managed(1, 'Beta GmbH', true), managed(2, 'Gamma AG', true)]);

      expect(el.querySelector('.account-notice')).toBeNull();
    });

    it('renders nothing when the customers cannot be loaded', () => {
      setup(AGENT);

      httpMock.expectOne(MANAGED_CLIENTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(el.querySelector('.account-notice')).toBeNull();
    });

    it('does not reload the customers when the agent profile is merely refreshed', () => {
      setup(AGENT);
      answerManagedClients([managed(1, 'Beta GmbH', false)]);

      signIn({ ...AGENT, firstName: 'Janet' });

      httpMock.expectNone(MANAGED_CLIENTS_URL);
      expect(title()).toBe('1 of your customers has no delivery address on file.');
    });
  });

  describe('dismissal', () => {
    it('hides the notice and remembers the dismissal for the browser session', () => {
      setup(CUSTOMER_WITHOUT_ADDRESS);

      dismiss();

      expect(el.querySelector('.account-notice')).toBeNull();
      expect(sessionStorage.getItem('accountNoticeDismissed:7:no-delivery-address')).toBe('1');
    });

    it('stays hidden after a reload within the same browser session', () => {
      sessionStorage.setItem('accountNoticeDismissed:7:no-delivery-address', '1');

      setup(CUSTOMER_WITHOUT_ADDRESS);

      expect(el.querySelector('.account-notice')).toBeNull();
    });

    it('still shows a different notice than the one that was dismissed', () => {
      sessionStorage.setItem('accountNoticeDismissed:7:no-delivery-address', '1');

      setup(NO_ROLE_USER);

      expect(title()).toBe('Your account has no webshop role yet.');
    });

    it('shows the same notice to another user who signs in on the same tab', () => {
      setup(CUSTOMER_WITHOUT_ADDRESS);
      dismiss();

      signIn({ ...CUSTOMER_WITHOUT_ADDRESS, id: 8, email: 'john@example.com' });

      expect(title()).toBe('Your company has no delivery address on file.');
    });

    it('keeps the notice hidden for the user who dismissed it when the profile is refreshed', () => {
      setup(CUSTOMER_WITHOUT_ADDRESS);
      dismiss();

      signIn({ ...CUSTOMER_WITHOUT_ADDRESS });

      expect(el.querySelector('.account-notice')).toBeNull();
    });

    it('still hides the notice when the session storage is unavailable', () => {
      setup(NO_ROLE_USER);
      spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');

      dismiss();

      expect(el.querySelector('.account-notice')).toBeNull();
    });
  });

  describe('when the signed-in user changes', () => {
    it('shows the notice once a user with an account problem signs in', () => {
      setup(null);

      signIn(CUSTOMER_WITHOUT_ADDRESS);

      expect(title()).toBe('Your company has no delivery address on file.');
    });

    it('removes the notice when the user signs out', () => {
      setup(NO_ROLE_USER);

      signIn(null);

      expect(el.querySelector('.account-notice')).toBeNull();
    });

    it('removes the notice once the problem is fixed on the account', () => {
      setup(CUSTOMER_WITHOUT_ADDRESS);

      signIn(CUSTOMER);

      expect(el.querySelector('.account-notice')).toBeNull();
    });

    it('loads the managed customers when an agent signs in', () => {
      setup(null);

      signIn(AGENT);
      answerManagedClients([managed(1, 'Beta GmbH', false)]);

      expect(title()).toBe('1 of your customers has no delivery address on file.');
    });
  });
});
