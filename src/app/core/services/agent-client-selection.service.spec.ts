import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { AgentClientSelectionService } from './agent-client-selection.service';
import { ManagedClientResponse } from './http/agent.service';
import { AuthService } from '@core/auth/auth.service';
import { User } from '@core/models/auth.model';

const STORAGE_KEY = 'agentSelectedClient';

function client(id: number, extra: Partial<ManagedClientResponse> = {}): ManagedClientResponse {
  return { id, name: `Customer ${id}`, code: `C${id}`, isActive: true, isArchived: false, ...extra };
}

function user(roles: string[]): User {
  return { id: 1, email: 'u@example.test', firstName: 'U', lastName: 'Ser', roles } as User;
}

const AGENT = user(['ROLE_USER_CLIENT_AGENT', 'ROLE_USER']);

describe('AgentClientSelectionService', () => {
  let service: AgentClientSelectionService;
  let currentUser$: BehaviorSubject<User | null>;

  function setup(initialUser: User | null = AGENT, platformId: 'browser' | 'server' = 'browser'): void {
    currentUser$ = new BehaviorSubject<User | null>(initialUser);
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platformId },
        { provide: AuthService, useValue: { currentUser$ } }
      ]
    });
    service = TestBed.inject(AgentClientSelectionService);
  }

  function storedId(): number | null {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw).id : null;
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('starts without a selection', () => {
    setup();
    expect(service.getSelectedClient()).toBeNull();
  });

  it('selecting a customer publishes and stores it', () => {
    setup();
    const seen: (number | null)[] = [];
    service.selectedClient$.subscribe(c => seen.push(c?.id ?? null));

    service.selectClient(client(7));

    expect(service.getSelectedClient()?.id).toBe(7);
    expect(seen).toEqual([null, 7]);
    expect(storedId()).toBe(7);
  });

  it('clearing the selection publishes null and removes the stored copy', () => {
    setup();
    service.selectClient(client(7));

    service.clearSelection();

    expect(service.getSelectedClient()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('restores the selection of the previous page load for an agent', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(client(7)));
    setup();
    expect(service.getSelectedClient()?.name).toBe('Customer 7');
  });

  it('ignores an unreadable stored selection', () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    setup();
    expect(service.getSelectedClient()).toBeNull();
  });

  it('drops a stored selection when the signed-in user is not an agent', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(client(7)));
    setup(user(['ROLE_CLIENT', 'ROLE_USER']));

    expect(service.getSelectedClient()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('drops the selection when the agent signs out or another user signs in', () => {
    setup();
    service.selectClient(client(7));

    currentUser$.next(null);
    expect(service.getSelectedClient()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    currentUser$.next(AGENT);
    service.selectClient(client(8));
    currentUser$.next(user(['ROLE_CLIENT_ADMIN', 'ROLE_USER']));
    expect(service.getSelectedClient()).toBeNull();
  });

  it('keeps the selection while the agent profile is refreshed', () => {
    setup();
    service.selectClient(client(7));

    currentUser$.next({ ...AGENT, firstName: 'Changed' });

    expect(service.getSelectedClient()?.id).toBe(7);
  });

  it('selectedClientChanges$ fires on a switch to another customer only', () => {
    setup();
    service.selectClient(client(7));
    const changes: (number | null)[] = [];
    service.selectedClientChanges$.subscribe(c => changes.push(c?.id ?? null));

    service.selectClient(client(7, { name: 'Renamed' }));
    expect(changes).toEqual([]);

    service.selectClient(client(8));
    service.clearSelection();
    expect(changes).toEqual([8, null]);
  });

  describe('validateAgainstList', () => {
    it('accepts any list while nothing is selected', () => {
      setup();
      expect(service.validateAgainstList([])).toBeTrue();
      expect(service.getSelectedClient()).toBeNull();
    });

    it('replaces the selection with the fresh copy without announcing a switch', () => {
      setup();
      service.selectClient(client(7, { purchaseLimit: '1000.00', amountSpent: '0.00' }));
      const changes: unknown[] = [];
      service.selectedClientChanges$.subscribe(c => changes.push(c));

      const valid = service.validateAgainstList([client(6), client(7, { purchaseLimit: '1000.00', amountSpent: '250.00' })]);

      expect(valid).toBeTrue();
      expect(service.getSelectedClient()?.amountSpent).toBe('250.00');
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).amountSpent).toBe('250.00');
      expect(changes).toEqual([]);
    });

    it('clears a selection that is no longer managed by the agent', () => {
      setup();
      service.selectClient(client(7));

      expect(service.validateAgainstList([client(6)])).toBeFalse();
      expect(service.getSelectedClient()).toBeNull();
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });
  });

  it('does not touch storage on the server', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(client(7)));
    setup(AGENT, 'server');
    expect(service.getSelectedClient()).toBeNull();

    service.selectClient(client(8));
    expect(service.getSelectedClient()?.id).toBe(8);
    expect(storedId()).toBe(7);

    service.clearSelection();
    expect(storedId()).toBe(7);
  });
});
