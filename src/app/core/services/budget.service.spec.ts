import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject, of } from 'rxjs';
import { BudgetService } from './budget.service';
import { AgentClientSelectionService } from './agent-client-selection.service';
import { ManagedClientResponse } from './http/agent.service';
import { AuthService } from '@core/auth/auth.service';
import { User } from '@core/models/auth.model';
import { environment } from '@env/environment';

type ClientFigures = { purchaseLimit?: number | null; amountSpent?: number | null };

function customer(figures: ClientFigures | null, roles = ['ROLE_CLIENT', 'ROLE_USER']): User {
  return {
    id: 1, email: 'u@example.test', firstName: 'U', lastName: 'Ser', roles,
    client: figures ? { id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false, ...figures } : undefined
  } as User;
}

function managed(id: number, purchaseLimit: string | null, amountSpent: string | null): ManagedClientResponse {
  return { id, name: `Customer ${id}`, code: `C${id}`, isActive: true, isArchived: false, purchaseLimit, amountSpent };
}

describe('BudgetService', () => {
  const managedClientsUrl = `${environment.apiBaseUrl}${environment.apiPath}/agent/managed-clients`;
  let service: BudgetService;
  let httpMock: HttpTestingController;
  let currentUser$: BehaviorSubject<User | null>;
  let selection: AgentClientSelectionService;
  let checkSession: jasmine.Spy;

  function setup(initialUser: User | null): void {
    currentUser$ = new BehaviorSubject<User | null>(initialUser);
    checkSession = jasmine.createSpy('checkSession').and.returnValue(of(null));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: { currentUser$, getCurrentUser: () => currentUser$.value, checkSession }
        }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    selection = TestBed.inject(AgentClientSelectionService);
    service = TestBed.inject(BudgetService);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  describe('customer', () => {
    it('reports limit, open payments and what is left', () => {
      setup(customer({ purchaseLimit: 1000, amountSpent: 250.5 }));
      expect(service.budget()).toEqual({ limit: 1000, open: 250.5, remaining: 749.5 });
    });

    it('treats missing open payments as zero', () => {
      setup(customer({ purchaseLimit: 1000, amountSpent: null }));
      expect(service.budget()).toEqual({ limit: 1000, open: 0, remaining: 1000 });
    });

    it('never reports a negative remainder when the limit is exceeded', () => {
      setup(customer({ purchaseLimit: 1000, amountSpent: 1200 }));
      expect(service.budget()).toEqual({ limit: 1000, open: 1200, remaining: 0 });
    });

    it('has no budget without a limit', () => {
      for (const purchaseLimit of [null, undefined, 0, -5]) {
        TestBed.resetTestingModule();
        setup(customer({ purchaseLimit, amountSpent: 300 }));
        expect(service.budget()).withContext(String(purchaseLimit)).toBeNull();
      }
    });

    it('has no budget without a company or while signed out', () => {
      setup(customer(null));
      expect(service.budget()).toBeNull();

      currentUser$.next(null);
      expect(service.budget()).toBeNull();
    });

    it('follows the figures of a refreshed profile', () => {
      setup(customer({ purchaseLimit: 1000, amountSpent: 0 }));
      currentUser$.next(customer({ purchaseLimit: 1000, amountSpent: 400 }));
      expect(service.budget()?.remaining).toBe(600);
    });

    it('refresh re-reads the profile and does not ask for managed clients', () => {
      setup(customer({ purchaseLimit: 1000, amountSpent: 0 }));
      service.refresh();

      expect(checkSession).toHaveBeenCalledTimes(1);
      httpMock.expectNone(managedClientsUrl);
    });
  });

  describe('agent', () => {
    const agent = customer({ purchaseLimit: 5000, amountSpent: 100 }, ['ROLE_USER_CLIENT_AGENT', 'ROLE_USER']);

    it('has no budget while no customer is selected, whatever the own company allows', () => {
      setup(agent);
      expect(service.budget()).toBeNull();
    });

    it('reports the selected customer figures, parsed from decimal strings, with the customer name', () => {
      setup(agent);
      selection.selectClient(managed(21, '1000.00', '250.50'));

      expect(service.budget()).toEqual({ limit: 1000, open: 250.5, remaining: 749.5, customerName: 'Customer 21' });
    });

    it('switches with the selected customer and disappears when the selection is cleared', () => {
      setup(agent);
      selection.selectClient(managed(21, '1000.00', '0.00'));
      selection.selectClient(managed(22, '300.00', '450.00'));
      expect(service.budget()).toEqual({ limit: 300, open: 450, remaining: 0, customerName: 'Customer 22' });

      selection.clearSelection();
      expect(service.budget()).toBeNull();
    });

    it('has no budget for a customer without a limit or with an unreadable one', () => {
      setup(agent);
      for (const limit of [null, '0.00', 'n/a']) {
        selection.selectClient(managed(21, limit, '10.00'));
        expect(service.budget()).withContext(String(limit)).toBeNull();
      }
    });

    it('refresh reloads the managed customers and updates the selected one', () => {
      setup(agent);
      selection.selectClient(managed(21, '1000.00', '0.00'));

      service.refresh();
      const req = httpMock.expectOne(managedClientsUrl);
      expect(req.request.method).toBe('GET');
      req.flush({ totalItems: 2, member: [managed(20, null, null), managed(21, '1000.00', '640.00')] });

      expect(checkSession).not.toHaveBeenCalled();
      expect(service.budget()?.open).toBe(640);
      expect(service.budget()?.remaining).toBe(360);
    });

    it('refresh drops the budget when the selected customer is no longer managed', () => {
      setup(agent);
      selection.selectClient(managed(21, '1000.00', '0.00'));

      service.refresh();
      httpMock.expectOne(managedClientsUrl).flush({ totalItems: 0, member: [] });

      expect(selection.getSelectedClient()).toBeNull();
      expect(service.budget()).toBeNull();
    });

    it('refresh keeps the last known figures when the request fails', () => {
      setup(agent);
      selection.selectClient(managed(21, '1000.00', '100.00'));

      service.refresh();
      httpMock.expectOne(managedClientsUrl).flush({}, { status: 500, statusText: 'Server Error' });

      expect(service.budget()?.open).toBe(100);
    });
  });
});
