import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { VatLabelService, VatLine } from './vat-label.service';
import { AgentClientSelectionService } from './agent-client-selection.service';
import { ManagedClientResponse } from './http/agent.service';
import { AuthService } from '@core/auth/auth.service';
import { User } from '@core/models/auth.model';

function userOf(vatExempt?: boolean, roles = ['ROLE_CLIENT', 'ROLE_USER']): User {
  return {
    id: 1, email: 'u@example.test', firstName: 'U', lastName: 'Ser', roles,
    client: {
      '@id': '/api/v1/clients/3', '@type': 'Client', id: 3, name: 'Acme', code: 'AC', isActive: true, isArchived: false,
      ...(vatExempt === undefined ? {} : { vatExempt })
    }
  };
}

function managed(id: number, vatExempt?: boolean): ManagedClientResponse {
  return { id, name: `Customer ${id}`, code: `C${id}`, isActive: true, isArchived: false, ...(vatExempt === undefined ? {} : { vatExempt }) };
}

describe('VatLabelService', () => {
  let service: VatLabelService;
  let currentUser$: BehaviorSubject<User | null>;
  let selected$: BehaviorSubject<ManagedClientResponse | null>;

  function setup(user: User | null, selected: ManagedClientResponse | null = null): void {
    currentUser$ = new BehaviorSubject<User | null>(user);
    selected$ = new BehaviorSubject<ManagedClientResponse | null>(selected);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { currentUser$, getCurrentUser: () => currentUser$.value } },
        { provide: AgentClientSelectionService, useValue: { selectedClient$: selected$, getSelectedClient: () => selected$.value } }
      ]
    });
    service = TestBed.inject(VatLabelService);
  }

  const own: VatLine[] = [{}, {}];

  describe('customer (own company)', () => {
    it('names the VAT for a company that pays it, also when /me has no flag', () => {
      for (const flag of [false, undefined]) {
        TestBed.resetTestingModule();
        setup(userOf(flag));
        expect(service.totalLabel(own)).withContext(String(flag)).toBe('Total value without 20 % VAT');
      }
    });

    it('says "Total value" for a VAT-exempt company, with or without lines', () => {
      setup(userOf(true));
      expect(service.totalLabel(own)).toBe('Total value');
      expect(service.totalLabel([])).toBe('Total value');
    });

    it('follows the user when it changes', () => {
      setup(userOf(true));
      currentUser$.next(userOf(false));
      expect(service.paysVat(own)).toBeTrue();
    });

    it('names the VAT when nobody is logged in', () => {
      setup(null);
      expect(service.paysVat(own)).toBeTrue();
    });
  });

  describe('client agent (lines for managed clients)', () => {
    const agent = userOf(false, ['ROLE_USER_CLIENT_AGENT', 'ROLE_USER']);

    it('goes by the flag stored on each line, not the agent\'s own company', () => {
      setup(agent);
      expect(service.paysVat([{ clientId: 7, clientVatExempt: true }, { clientId: 9, clientVatExempt: true }])).toBeFalse();
      expect(service.paysVat([{ clientId: 7, clientVatExempt: true }, { clientId: 9, clientVatExempt: false }])).toBeTrue();
    });

    it('prefers the selected client\'s fresh flag over the one stored on its lines', () => {
      setup(agent, managed(7, true));
      expect(service.paysVat([{ clientId: 7, clientVatExempt: false }])).toBeFalse();

      selected$.next(managed(7, false));
      expect(service.paysVat([{ clientId: 7, clientVatExempt: true }])).toBeTrue();
    });

    it('falls back to the logged-in company\'s flag when nothing is known about the client', () => {
      setup(userOf(true, ['ROLE_USER_CLIENT_AGENT', 'ROLE_USER']), managed(9));
      expect(service.paysVat([{ clientId: 7 }])).toBeFalse();
      expect(service.paysVat([{ clientId: 9 }])).toBeFalse();

      TestBed.resetTestingModule();
      setup(agent);
      expect(service.paysVat([{ clientId: 7 }])).toBeTrue();
    });

    it('takes the agent\'s own company for lines without a client', () => {
      setup(agent);
      expect(service.paysVat([{ clientId: 7, clientVatExempt: true }, {}])).toBeTrue();
    });
  });
});
