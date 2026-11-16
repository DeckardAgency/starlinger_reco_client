import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { AGENT_SELECTED_CLIENT_STORAGE_KEY } from '@core/auth/session-storage-keys';
import { User } from '@core/models';
import { USER_ROLES } from '@core/models/auth.model';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { MyClientsComponent } from './my-clients.component';

const MANAGED_CLIENTS_URL = `${environment.apiBaseUrl}${environment.apiPath}/agent/managed-clients`;

const BETA: ManagedClientResponse = {
  id: 11, name: 'Beta GmbH', code: 'BETA', isActive: true, isArchived: false, hasActiveDeliveryAddress: true,
  address: 'Hauptstrasse 1, Vienna', email: 'office@beta.example', phoneNumber: '+43 1 234'
};
const GAMMA: ManagedClientResponse = { id: 12, name: 'Gamma AG', code: 'GAMMA', isActive: true, isArchived: false, hasActiveDeliveryAddress: false };
const DELTA: ManagedClientResponse = { id: 13, name: 'Delta Ltd', code: 'DELTA', isActive: false, isArchived: false };
const OMEGA: ManagedClientResponse = { id: 14, name: 'Omega SA', code: 'OMEGA', isActive: false, isArchived: true };
const AGENT: User = { id: 7, email: 'agent@example.com', roles: [USER_ROLES.CLIENT_AGENT], firstName: 'Ann', lastName: 'Agent' };

describe('MyClientsComponent', () => {
  let fixture: ComponentFixture<MyClientsComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let router: Router;
  let selection: AgentClientSelectionService;

  /** Creates the page; the managed-clients request is left open. */
  function create(stored: ManagedClientResponse | null = null): void {
    if (stored) {
      localStorage.setItem(AGENT_SELECTED_CLIENT_STORAGE_KEY, JSON.stringify(stored));
    }
    TestBed.configureTestingModule({
      imports: [MyClientsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser$: new BehaviorSubject<User | null>(AGENT) } }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    selection = TestBed.inject(AgentClientSelectionService);
    fixture = TestBed.createComponent(MyClientsComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  function setup(clients: ManagedClientResponse[] = [BETA, GAMMA, DELTA, OMEGA], stored: ManagedClientResponse | null = null): void {
    create(stored);
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush({ member: clients, totalItems: clients.length });
    fixture.detectChanges();
  }

  function card(name: string): HTMLElement {
    const found = Array.from(el.querySelectorAll<HTMLElement>('.client-card'))
      .find(c => c.querySelector('.client-card__name')!.textContent!.trim() === name);
    if (!found) {
      throw new Error(`No card for ${name}`);
    }
    return found;
  }

  function badges(name: string): string[] {
    return Array.from(card(name).querySelectorAll('ui-badge')).map(b => b.textContent!.trim());
  }

  function buttonLabels(name: string): string[] {
    return Array.from(card(name).querySelectorAll('ui-button button')).map(b => b.textContent!.trim());
  }

  function clickInCard(name: string, label: string): void {
    Array.from(card(name).querySelectorAll<HTMLButtonElement>('ui-button button'))
      .find(b => b.textContent!.trim() === label)!
      .click();
    fixture.detectChanges();
  }

  function storedClient(): ManagedClientResponse | null {
    const raw = localStorage.getItem(AGENT_SELECTED_CLIENT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  }

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('requests the customers managed by the agent and shows a spinner meanwhile', () => {
    create();

    const req = httpMock.expectOne(MANAGED_CLIENTS_URL);
    expect(req.request.method).toBe('GET');
    expect(el.querySelector('ui-spinner')).not.toBeNull();
    expect(el.querySelector('.my-clients__count')).toBeNull();
    req.flush({ member: [], totalItems: 0 });
  });

  it('shows one card per customer with the number of customers', () => {
    setup();

    expect(el.querySelector('ui-spinner')).toBeNull();
    expect(el.querySelector('.my-clients__count')!.textContent!.trim()).toBe('4');
    expect(Array.from(el.querySelectorAll('.client-card__name')).map(n => n.textContent!.trim()))
      .toEqual(['Beta GmbH', 'Gamma AG', 'Delta Ltd', 'Omega SA']);
    expect(card('Beta GmbH').querySelector('.client-card__code')!.textContent!.trim()).toBe('BETA');
  });

  it('shows address, e-mail and phone only where the customer has them', () => {
    setup();

    const beta = card('Beta GmbH').querySelector('.client-card__meta')!.textContent!;
    expect(beta).toContain('Hauptstrasse 1, Vienna');
    expect(beta).toContain('office@beta.example');
    expect(beta).toContain('+43 1 234');
    expect(card('Gamma AG').querySelectorAll('.client-card__meta dt').length).toBe(0);
  });

  it('flags a customer without a delivery address', () => {
    setup();

    expect(badges('Gamma AG')).toEqual(['No delivery address']);
  });

  it('shows no badge for an active customer with a delivery address', () => {
    setup();

    expect(badges('Beta GmbH')).toEqual([]);
  });

  it('does not flag a customer whose delivery address state is unknown', () => {
    setup();

    expect(badges('Delta Ltd')).not.toContain('No delivery address');
  });

  it('flags inactive and archived customers', () => {
    setup();

    expect(badges('Delta Ltd')).toEqual(['Inactive']);
    expect(badges('Omega SA')).toEqual(['Archived']);
  });

  it('says so when the agent manages no customers', () => {
    setup([]);

    expect(el.textContent).toContain('No customers yet');
    expect(el.querySelector('.my-clients__count')!.textContent!.trim()).toBe('0');
    expect(el.querySelector('.client-card')).toBeNull();
  });

  it('stores the customer and opens the shop on "Select & shop"', () => {
    setup();

    clickInCard('Gamma AG', 'Select & shop');

    expect(selection.getSelectedClient()).toEqual(GAMMA);
    expect(storedClient()).toEqual(GAMMA);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
  });

  it('marks the selected customer and names it in the selection banner', () => {
    setup();

    clickInCard('Beta GmbH', 'Select & shop');

    expect(el.querySelector('.my-clients__selection')!.textContent).toContain('Ordering on behalf of Beta GmbH');
    expect(badges('Beta GmbH')).toEqual(['Selected']);
    expect(card('Beta GmbH').classList).toContain('client-card--selected');
    expect(buttonLabels('Beta GmbH')).toEqual(['Continue to shop', 'View']);
    expect(buttonLabels('Gamma AG')).toEqual(['Select & shop', 'View']);
  });

  it('shows no selection banner while no customer is selected', () => {
    setup();

    expect(el.querySelector('.my-clients__selection')).toBeNull();
  });

  it('restores the customer selected on a previous visit', () => {
    setup([BETA, GAMMA], BETA);

    expect(el.querySelector('.my-clients__selection')!.textContent).toContain('Beta GmbH');
    expect(badges('Beta GmbH')).toEqual(['Selected']);
  });

  it('drops a remembered customer that is no longer managed by the agent', () => {
    setup([GAMMA], BETA);

    expect(el.querySelector('.my-clients__selection')).toBeNull();
    expect(selection.getSelectedClient()).toBeNull();
    expect(storedClient()).toBeNull();
  });

  it('clears the selection from the banner', () => {
    setup([BETA, GAMMA], BETA);

    Array.from(el.querySelectorAll<HTMLButtonElement>('.my-clients__selection ui-button button'))
      .find(b => b.textContent!.trim() === 'Clear')!
      .click();
    fixture.detectChanges();

    expect(selection.getSelectedClient()).toBeNull();
    expect(storedClient()).toBeNull();
    expect(el.querySelector('.my-clients__selection')).toBeNull();
    expect(badges('Beta GmbH')).toEqual([]);
  });

  it('opens the details of a customer without selecting it', () => {
    setup();

    clickInCard('Gamma AG', 'View');

    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/my-clients', 12, 'view']);
    expect(selection.getSelectedClient()).toBeNull();
  });

  it('shows an error with a retry instead of the list when loading fails', () => {
    spyOn(console, 'error'); // the failure is logged
    create();

    httpMock.expectOne(MANAGED_CLIENTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(el.textContent).toContain("Couldn't load your customers");
    expect(el.textContent).toContain('Failed to load your customers. Please try again.');
    expect(el.querySelector('.my-clients__count')).toBeNull();
    expect(el.querySelector('.client-card')).toBeNull();
  });

  it('loads the customers again on Retry', () => {
    spyOn(console, 'error'); // the failure is logged
    create();
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('.ui-empty-state__action')!.click();
    fixture.detectChanges();
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush({ member: [BETA], totalItems: 1 });
    fixture.detectChanges();

    expect(el.textContent).not.toContain("Couldn't load your customers");
    expect(el.querySelectorAll('.client-card').length).toBe(1);
  });

  it('keeps the remembered customer when the list cannot be loaded', () => {
    spyOn(console, 'error'); // the failure is logged
    create(BETA);

    httpMock.expectOne(MANAGED_CLIENTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(selection.getSelectedClient()).toEqual(BETA);
  });
});
