import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '@core/auth/auth.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';

/** A cart line as far as VAT goes: the company it is ordered for, if not the user's own. */
export interface VatLine {
  clientId?: number;
  clientVatExempt?: boolean;
}

export const TOTAL_LABEL_WITH_VAT_NOTE = 'Total value without 20 % VAT';
export const TOTAL_LABEL = 'Total value';

/**
 * Which label the net total gets. Prices are net; a company that pays VAT (20 %) sees
 * "Total value without 20 % VAT", a VAT-exempt one just "Total value" (the old shop's
 * wording, also used by the backend's confirmation e-mail and order PDF).
 *
 * The backend taxes each line by the company it is for, so for a client agent's line
 * that is the managed client: the selected client's flag (fresh from the managed-clients
 * list), else the flag stored on the line when it was added, else the logged-in
 * company's. Lines without a client are the logged-in company's own.
 */
@Injectable({ providedIn: 'root' })
export class VatLabelService {
  private readonly auth = inject(AuthService);
  private readonly agentSelection = inject(AgentClientSelectionService);

  private readonly user = toSignal(this.auth.currentUser$, { initialValue: this.auth.getCurrentUser() });
  private readonly selectedClient = toSignal(this.agentSelection.selectedClient$, {
    initialValue: this.agentSelection.getSelectedClient()
  });

  /** True when any of the lines (or, with none, the user's own company) pays VAT. Reads signals. */
  paysVat(lines: readonly VatLine[]): boolean {
    const ownExempt = this.user()?.client?.vatExempt === true;
    if (lines.length === 0) {
      return !ownExempt;
    }
    const selected = this.selectedClient();
    return lines.some(line => {
      if (line.clientId == null) {
        return !ownExempt;
      }
      const exempt = selected?.id === line.clientId && selected.vatExempt !== undefined
        ? selected.vatExempt
        : line.clientVatExempt ?? ownExempt;
      return !exempt;
    });
  }

  /** The total's label for these lines. Reads signals, so it can back a computed(). */
  totalLabel(lines: readonly VatLine[]): string {
    return this.paysVat(lines) ? TOTAL_LABEL_WITH_VAT_NOTE : TOTAL_LABEL;
  }
}
