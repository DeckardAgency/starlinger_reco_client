import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, map, of } from 'rxjs';
import { environment } from '@env/environment';
import { LoggerService } from '@core/services/logger.service';

export interface OrderLimitsResponse {
  windowDays: number;
  /** product id => quantity the company ordered within the window */
  ordered: Record<string, number>;
}

/** Key of the user's own company in the cache (agents use the customer's id). */
const SELF = 'self';

/**
 * The old shop's order limit: a product's quoteItemLimit is the most one company
 * may order within 14 days. This service knows what each company already ordered
 * in that window, so the cart can cap a line at the rest. The API enforces the
 * same rule when the order is placed; this only keeps the cart honest.
 */
@Injectable({ providedIn: 'root' })
export class OrderLimitService {
  private http = inject(HttpClient);
  private logger = inject(LoggerService);
  private apiUrl = `${environment.apiBaseUrl}${environment.apiPath}/order-limits`;

  /** company key => product id => quantity ordered within the window */
  private readonly orderedByCompany = signal<Record<string, Record<number, number>>>({});

  /** What the company (own: no clientId) ordered of a product within the window. */
  ordered(productId: number, clientId?: number): number {
    return this.orderedByCompany()[this.key(clientId)]?.[productId] ?? 0;
  }

  /** Load (or reload) a company's quantities. Failures leave the cap at the plain limit. */
  load(clientId?: number): void {
    this.fetch(clientId).subscribe();
  }

  /**
   * Completes once the company's quantities are known: right away when they were loaded
   * before, else after loading them (also when that fails: the cap is then the plain
   * limit, the API still refuses an order over it).
   */
  ensureLoaded(clientId?: number): Observable<void> {
    return this.key(clientId) in this.orderedByCompany() ? of(undefined) : this.fetch(clientId);
  }

  private fetch(clientId?: number): Observable<void> {
    const params = clientId ? new HttpParams().set('clientId', String(clientId)) : undefined;
    return this.http.get<OrderLimitsResponse>(this.apiUrl, { params }).pipe(
      map(response => {
        const ordered: Record<number, number> = {};
        for (const [productId, quantity] of Object.entries(response.ordered ?? {})) {
          ordered[Number(productId)] = Number(quantity) || 0;
        }
        this.orderedByCompany.update(all => ({ ...all, [this.key(clientId)]: ordered }));
      }),
      catchError(err => {
        this.logger.error('Could not load the order limits:', err);
        return of(undefined);
      })
    );
  }

  /** Reload every company loaded so far, e.g. after an order was placed. */
  refresh(): void {
    for (const key of Object.keys(this.orderedByCompany())) {
      this.load(key === SELF ? undefined : Number(key));
    }
  }

  /** Forget everything (the session ended). */
  clear(): void {
    this.orderedByCompany.set({});
  }

  private key(clientId?: number): string {
    return clientId ? String(clientId) : SELF;
  }
}
