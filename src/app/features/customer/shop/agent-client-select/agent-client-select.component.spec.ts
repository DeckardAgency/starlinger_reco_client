import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { AGENT_SELECTED_CLIENT_STORAGE_KEY } from '@core/auth/session-storage-keys';
import { User } from '@core/models';
import { USER_ROLES } from '@core/models/auth.model';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { AgentClientSelectComponent } from './agent-client-select.component';

const MANAGED_CLIENTS_URL = `${environment.apiBaseUrl}${environment.apiPath}/agent/managed-clients`;

const BETA: ManagedClientResponse = { id: 11, name: 'Beta GmbH', code: 'BETA', isActive: true, isArchived: false, hasActiveDeliveryAddress: true };
const GAMMA: ManagedClientResponse = { id: 12, name: 'Gamma AG', code: 'GAMMA', isActive: true, isArchived: false, hasActiveDeliveryAddress: false };
const AGENT: User = { id: 7, email: 'agent@example.com', roles: [USER_ROLES.CLIENT_AGENT], firstName: 'Ann', lastName: 'Agent' };

describe('AgentClientSelectComponent', () => {
  let fixture: ComponentFixture<AgentClientSelectComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let selection: AgentClientSelectionService;
  let emitted: Array<ManagedClientResponse | null>;

  /** Creates the control; the managed-clients request is left open. */
  function create(stored: ManagedClientResponse | null = null): void {
    if (stored) {
      localStorage.setItem(AGENT_SELECTED_CLIENT_STORAGE_KEY, JSON.stringify(stored));
    }
    const auth = { currentUser$: new BehaviorSubject<User | null>(AGENT) };

    TestBed.configureTestingModule({
      imports: [AgentClientSelectComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    selection = TestBed.inject(AgentClientSelectionService);
    fixture = TestBed.createComponent(AgentClientSelectComponent);
    el = fixture.nativeElement;
    emitted = [];
    fixture.componentInstance.selectionChange.subscribe(client => emitted.push(client));
    fixture.detectChanges();
  }

  function setup(clients: ManagedClientResponse[] = [BETA, GAMMA], stored: ManagedClientResponse | null = null): void {
    create(stored);
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush({ member: clients, totalItems: clients.length });
    fixture.detectChanges();
  }

  function trigger(): HTMLButtonElement {
    return el.querySelector<HTMLButtonElement>('.acs__trigger')!;
  }

  function openPanel(): void {
    trigger().click();
    fixture.detectChanges();
  }

  function options(): HTMLButtonElement[] {
    return Array.from(el.querySelectorAll<HTMLButtonElement>('.acs__option'));
  }

  function choose(name: string): void {
    options().find(o => o.querySelector('.acs__name')!.textContent!.trim() === name)!.click();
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

  it('requests the customers managed by the agent', () => {
    create();

    const req = httpMock.expectOne(MANAGED_CLIENTS_URL);
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Accept')).toBe('application/ld+json');
    req.flush({ member: [], totalItems: 0 });
  });

  it('shows "Select" and a closed list while no customer is selected', () => {
    setup();

    expect(trigger().textContent!.trim()).toBe('Select');
    expect(el.querySelector('.acs__panel')).toBeNull();
  });

  it('lists the customers with name and code when opened', () => {
    setup();

    openPanel();

    expect(options().map(o => [
      o.querySelector('.acs__name')!.textContent!.trim(),
      o.querySelector('.acs__code')!.textContent!.trim()
    ])).toEqual([['Beta GmbH', 'BETA'], ['Gamma AG', 'GAMMA']]);
  });

  it('flags only the customers without a delivery address', () => {
    setup();

    openPanel();

    expect(options().map(o => o.querySelector('.acs__tag')?.textContent?.trim() ?? null))
      .toEqual([null, 'No delivery address']);
  });

  it('says so when the agent manages no customers', () => {
    setup([]);

    openPanel();

    expect(el.querySelector('.acs__empty')!.textContent!.trim()).toBe('No customers');
  });

  it('stores the chosen customer, announces it, shows its name and closes the list', () => {
    setup();
    openPanel();

    choose('Beta GmbH');

    expect(selection.getSelectedClient()).toEqual(BETA);
    expect(storedClient()).toEqual(BETA);
    expect(emitted).toEqual([BETA]);
    expect(trigger().textContent!.trim()).toBe('Beta GmbH');
    expect(el.querySelector('.acs__panel')).toBeNull();
  });

  it('lets the agent pick a customer without a delivery address (prices can still be browsed)', () => {
    setup();
    openPanel();

    choose('Gamma AG');

    expect(selection.getSelectedClient()).toEqual(GAMMA);
  });

  it('switches the selection when another customer is chosen', () => {
    setup();
    openPanel();
    choose('Beta GmbH');

    openPanel();
    choose('Gamma AG');

    expect(selection.getSelectedClient()).toEqual(GAMMA);
    expect(emitted).toEqual([BETA, GAMMA]);
  });

  it('marks the selected customer in the list', () => {
    setup();
    openPanel();
    choose('Beta GmbH');

    openPanel();

    expect(options().map(o => o.querySelector('.acs__check')!.classList.contains('acs__check--on'))).toEqual([true, false]);
  });

  it('clears the selection when the selected customer is chosen again', () => {
    setup();
    openPanel();
    choose('Beta GmbH');

    openPanel();
    choose('Beta GmbH');

    expect(selection.getSelectedClient()).toBeNull();
    expect(storedClient()).toBeNull();
    expect(emitted).toEqual([BETA, null]);
    expect(trigger().textContent!.trim()).toBe('Select');
  });

  it('starts with the customer remembered from the previous visit', () => {
    create(BETA);

    expect(trigger().textContent!.trim()).toBe('Beta GmbH');
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush({ member: [BETA, GAMMA], totalItems: 2 });
  });

  it('refreshes the remembered customer with the data from the server', () => {
    const fresh = { ...BETA, hasActiveDeliveryAddress: false, name: 'Beta GmbH & Co' };
    setup([fresh, GAMMA], BETA);

    expect(selection.getSelectedClient()).toEqual(fresh);
    expect(trigger().textContent!.trim()).toBe('Beta GmbH & Co');
  });

  it('drops a remembered customer that is no longer managed by the agent', () => {
    setup([GAMMA], BETA);

    expect(selection.getSelectedClient()).toBeNull();
    expect(storedClient()).toBeNull();
    expect(trigger().textContent!.trim()).toBe('Select');
  });

  it('keeps the remembered customer when the list cannot be loaded', () => {
    spyOn(console, 'error'); // the failure is logged
    create(BETA);

    httpMock.expectOne(MANAGED_CLIENTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(selection.getSelectedClient()).toEqual(BETA);
    expect(trigger().textContent!.trim()).toBe('Beta GmbH');
  });

  it('closes the list on a click outside the control', () => {
    setup();
    openPanel();

    document.body.click();
    fixture.detectChanges();

    expect(el.querySelector('.acs__panel')).toBeNull();
  });

  it('keeps the list open on a click inside the control', () => {
    setup();
    openPanel();

    el.querySelector<HTMLElement>('.acs__panel')!.click();
    fixture.detectChanges();

    expect(el.querySelector('.acs__panel')).not.toBeNull();
  });
});
