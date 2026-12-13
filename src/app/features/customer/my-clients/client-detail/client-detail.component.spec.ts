import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { AGENT_SELECTED_CLIENT_STORAGE_KEY } from '@core/auth/session-storage-keys';
import { User } from '@core/models';
import { USER_ROLES } from '@core/models/auth.model';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { ClientDetailComponent } from './client-detail.component';

const MANAGED_CLIENTS_URL = `${environment.apiBaseUrl}${environment.apiPath}/agent/managed-clients`;

const BETA: ManagedClientResponse = {
  id: 11, name: 'Beta GmbH', code: 'BETA', isActive: true, isArchived: false, hasActiveDeliveryAddress: true,
  address: 'Hauptstrasse 1, Vienna', email: 'office@beta.example', phoneNumber: '+43 1 234',
  vatNumber: 'ATU12345678', description: 'Key account'
};
const GAMMA: ManagedClientResponse = { id: 12, name: 'Gamma AG', code: 'GAMMA', isActive: false, isArchived: false, hasActiveDeliveryAddress: false };
const OMEGA: ManagedClientResponse = { id: 14, name: 'Omega SA', code: 'OMEGA', isActive: false, isArchived: true };
const AGENT: User = { id: 7, email: 'agent@example.com', roles: [USER_ROLES.CLIENT_AGENT], firstName: 'Ann', lastName: 'Agent' };

describe('ClientDetailComponent', () => {
  let httpMock: HttpTestingController;
  let router: Router;
  let harness: RouterTestingHarness;
  let selection: AgentClientSelectionService;
  let el: HTMLElement;

  function configure(stored: ManagedClientResponse | null = null): void {
    if (stored) {
      localStorage.setItem(AGENT_SELECTED_CLIENT_STORAGE_KEY, JSON.stringify(stored));
    }
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'customer/my-clients/:id/view', component: ClientDetailComponent }]),
        { provide: AuthService, useValue: { currentUser$: new BehaviorSubject<User | null>(AGENT) } }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    selection = TestBed.inject(AgentClientSelectionService);
  }

  function open(id: string): void {
    RouterTestingHarness.create(`/customer/my-clients/${id}/view`).then(h => (harness = h));
    tick();
    el = harness.routeNativeElement as HTMLElement;
  }

  /** Opens the page of a customer and answers the list request. */
  function openWith(id: number, clients: ManagedClientResponse[] = [BETA, GAMMA, OMEGA], stored: ManagedClientResponse | null = null): void {
    configure(stored);
    open(String(id));
    httpMock.expectOne(MANAGED_CLIENTS_URL).flush({ member: clients, totalItems: clients.length });
    harness.detectChanges();
    spyOn(router, 'navigate').and.resolveTo(true);
  }

  function badges(): string[] {
    return Array.from(el.querySelectorAll('.client-detail__head ui-badge')).map(b => b.textContent!.trim());
  }

  function buttonLabels(): string[] {
    return Array.from(el.querySelectorAll('ui-button button')).map(b => b.textContent!.trim());
  }

  function click(label: string): void {
    Array.from(el.querySelectorAll<HTMLButtonElement>('ui-button button'))
      .find(b => b.textContent!.trim() === label)!
      .click();
    harness.detectChanges();
  }

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('loads the managed customers and shows a spinner meanwhile', fakeAsync(() => {
    configure();
    open('11');

    const req = httpMock.expectOne(MANAGED_CLIENTS_URL);
    expect(req.request.method).toBe('GET');
    expect(el.querySelector('ui-spinner')).not.toBeNull();
    req.flush({ member: [BETA], totalItems: 1 });
  }));

  it('shows name, code and contact data of the customer named in the URL', fakeAsync(() => {
    openWith(11);

    expect(el.querySelector('.client-detail__name')!.textContent!.trim()).toBe('Beta GmbH');
    expect(badges()).toEqual(['BETA']);
    const meta = Array.from(el.querySelectorAll('.client-detail__meta > div'))
      .map(row => [row.querySelector('dt')!.textContent!.trim(), row.querySelector('dd')!.textContent!.trim()]);
    expect(meta).toEqual([
      ['Address', 'Hauptstrasse 1, Vienna'],
      ['Email', 'office@beta.example'],
      ['Phone', '+43 1 234'],
      ['VAT', 'ATU12345678'],
      ['Notes', 'Key account']
    ]);
  }));

  it('shows no code badge for a customer without a customer number', fakeAsync(() => {
    openWith(11, [{ ...BETA, code: null }]);

    expect(el.querySelector('.client-detail__name')!.textContent!.trim()).toBe('Beta GmbH');
    expect(badges()).toEqual([]);
  }));

  it('flags an inactive customer without a delivery address', fakeAsync(() => {
    openWith(12);

    expect(badges()).toEqual(['GAMMA', 'Inactive', 'No delivery address']);
    expect(el.querySelectorAll('.client-detail__meta > div').length).toBe(0);
  }));

  it('flags an archived customer', fakeAsync(() => {
    openWith(14);

    expect(badges()).toEqual(['OMEGA', 'Archived']);
  }));

  it('reports an unknown customer when the id is not among the managed customers', fakeAsync(() => {
    openWith(99);

    expect(el.textContent).toContain('Customer not found');
    expect(el.querySelector('.client-detail__card')).toBeNull();
    expect(buttonLabels()).toEqual(['Back to my customers']);
  }));

  it('reports an unknown customer without asking the API when the id is not a number', fakeAsync(() => {
    configure();
    open('abc');
    harness.detectChanges();

    httpMock.expectNone(MANAGED_CLIENTS_URL);
    expect(el.textContent).toContain('Customer not found');
  }));

  it('shows an error with the way back when loading fails', fakeAsync(() => {
    spyOn(console, 'error'); // the failure is logged
    configure();
    open('11');

    httpMock.expectOne(MANAGED_CLIENTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
    harness.detectChanges();

    expect(el.textContent).toContain("Couldn't load this customer");
    expect(el.textContent).toContain('Failed to load this client. Please try again.');
    expect(el.textContent).not.toContain('Customer not found');
    expect(buttonLabels()).toEqual(['Back to my customers']);
  }));

  it('stores the customer and opens the shop on "Select & shop"', fakeAsync(() => {
    openWith(11);

    click('Select & shop');

    expect(selection.getSelectedClient()).toEqual(BETA);
    expect(JSON.parse(localStorage.getItem(AGENT_SELECTED_CLIENT_STORAGE_KEY)!)).toEqual(BETA);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
  }));

  it('marks the customer as selected and offers to continue shopping when it is the active one', fakeAsync(() => {
    openWith(11, [BETA, GAMMA], BETA);

    expect(badges()).toEqual(['BETA', 'Selected']);
    expect(buttonLabels()).toEqual(['Continue to shop', 'View orders', 'Back']);
  }));

  it('offers "Select & shop" for a customer that is not the active one', fakeAsync(() => {
    openWith(12, [BETA, GAMMA], BETA);

    expect(badges()).not.toContain('Selected');
    expect(buttonLabels()).toEqual(['Select & shop', 'View orders', 'Back']);
  }));

  it('opens the order list filtered to the customer on "View orders"', fakeAsync(() => {
    openWith(11);

    click('View orders');

    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/orders'], { queryParams: { search: 'Beta GmbH' } });
  }));

  it('returns to the customer list on Back', fakeAsync(() => {
    openWith(11);

    click('Back');

    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/my-clients']);
  }));

  it('returns to the customer list from the not-found state', fakeAsync(() => {
    openWith(99);

    click('Back to my customers');

    expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/my-clients']);
  }));
});
