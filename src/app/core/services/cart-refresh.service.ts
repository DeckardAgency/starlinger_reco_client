import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, forkJoin, map, of, throwError } from 'rxjs';
import { CartItem, CartService } from '@core/services/cart.service';
import { ProductService } from '@core/services/http/product.service';
import { AlertService } from '@core/services/alert.service';
import { LoggerService } from '@core/services/logger.service';
import { Product } from '@core/models/product.model';
import { ShopProduct } from '@core/models/shop-product.model';
import { toShopProduct, unitPriceOf } from '@core/models/shop-product.mapper';
import { formatEuro } from '@utils/format-utils';

/** What reloading the cart's products found. */
export interface CartRefreshResult {
  /** One line per changed price: "Price of P1 changed from € 0,64 to € 0,70". */
  priceChanges: string[];
  /** Lines whose product is gone (deleted, inactive) or out of stock. */
  unavailable: CartItem[];
  /** A product weighs something else now: the delivery charge has to be priced again. */
  weightChanged: boolean;
}

/** The old shop's heading when the cart was changed behind the customer's back. */
export const CART_CHANGED_TITLE = 'Your cart items have been changed!';
/** The old shop's text when the order would cost something else than shown (API 409). */
export const CART_CHANGED_MESSAGE = 'Your cart has been changed. Please review it before payment.';

/** Most ids the products API returns in one page. */
const PAGE_SIZE = 100;

/**
 * The cart keeps a copy of each product (price included) from the moment it was added.
 * This reloads them from the API, priced for the company each line is for (an agent's
 * customer: `forClient`), puts the fresh copies into the cart and says what changed.
 * Run when the cart or the checkout opens and right before an order is placed; the API
 * refuses an order whose total differs from what the checkout sent (409) in any case.
 */
@Injectable({ providedIn: 'root' })
export class CartRefreshService {
  private cart = inject(CartService);
  private products = inject(ProductService);
  private alert = inject(AlertService);
  private readonly logger = inject(LoggerService).createLogger('CartRefreshService');

  /**
   * Reloads the cart's products and updates the cart. Emits null when they could not be
   * loaded (the cart is left as it is; the API still checks the order).
   */
  refresh(): Observable<CartRefreshResult | null> {
    const lines = this.cart.cartItems();
    if (lines.length === 0) {
      return of({ priceChanges: [], unavailable: [], weightChanged: false });
    }

    return this.loadProducts(lines).pipe(
      map(fresh => this.apply(lines, fresh)),
      catchError(error => {
        this.logger.error('The cart could not be checked against the current prices:', error);
        return of(null);
      })
    );
  }

  /** Whether the reload changed anything the customer has to look at. */
  hasChanges(result: CartRefreshResult | null): boolean {
    return !!result && (result.priceChanges.length > 0 || result.unavailable.length > 0);
  }

  /**
   * Shows what changed. Lines that can no longer be ordered are offered for removal
   * ([Remove and continue] / [Cancel]); kept, they block the checkout.
   *
   * @param reason shown first, e.g. why the order was not placed
   * @returns true when unavailable lines were removed from the cart
   */
  async review(result: CartRefreshResult | null, reason?: string): Promise<boolean> {
    const lines = [
      ...(reason ? [reason] : []),
      ...(result?.priceChanges ?? [])
    ];
    const unavailable = result?.unavailable ?? [];

    if (unavailable.length > 0) {
      return this.offerRemoval(unavailable, lines);
    }
    if (lines.length > 0) {
      await this.alert.show({
        title: CART_CHANGED_TITLE,
        message: lines.join('\n'),
        type: 'warning',
        buttons: [{ text: 'OK', type: 'primary', value: true }]
      });
    }
    return false;
  }

  /**
   * The products the API named as no longer available (422 on placing): their lines are
   * marked and offered for removal, like on a reload.
   *
   * @returns true when they were removed from the cart
   */
  reviewUnavailable(productIds: number[]): Promise<boolean> {
    const lines = this.cart.markUnavailable(productIds);
    return lines.length > 0 ? this.offerRemoval(lines, []) : Promise.resolve(false);
  }

  private async offerRemoval(unavailable: CartItem[], before: string[]): Promise<boolean> {
    const names = unavailable.map(item => item.product.name || item.product.code).join(', ');
    const remove = await this.alert.show({
      title: CART_CHANGED_TITLE,
      message: [
        ...before,
        `These products are no longer available and will be removed from your cart: ${names}`
      ].join('\n'),
      type: 'warning',
      buttons: [
        { text: 'Cancel', type: 'secondary', value: false },
        { text: 'Remove and continue', type: 'primary', value: true }
      ]
    });
    if (remove !== true) {
      return false;
    }
    this.cart.removeItems(unavailable.map(item => item.id));
    return true;
  }

  /**
   * The lines' products, keyed by `<client id or self>:<product id>`. Agents' lines are
   * priced per customer. A customer the agent may no longer order for (403) or whose
   * prices are gone (404) leaves its products out, which marks them unavailable.
   */
  private loadProducts(lines: CartItem[]): Observable<Map<string, Product>> {
    const idsByClient = new Map<number | undefined, Set<number>>();
    for (const line of lines) {
      const ids = idsByClient.get(line.clientId) ?? new Set<number>();
      ids.add(line.product.id);
      idsByClient.set(line.clientId, ids);
    }

    const requests: Observable<{ clientId: number | undefined; products: Product[] }>[] = [];
    for (const [clientId, ids] of idsByClient) {
      const all = [...ids];
      for (let start = 0; start < all.length; start += PAGE_SIZE) {
        requests.push(this.products.getProductsByIds(all.slice(start, start + PAGE_SIZE), clientId).pipe(
          map(collection => ({ clientId, products: collection.member ?? [] })),
          catchError((error: unknown) => error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404)
            ? of({ clientId, products: [] })
            : throwError(() => error))
        ));
      }
    }

    return forkJoin(requests).pipe(map(pages => {
      const byKey = new Map<string, Product>();
      for (const { clientId, products } of pages) {
        for (const product of products) {
          byKey.set(productKey(clientId, product.id), product);
        }
      }
      return byKey;
    }));
  }

  private apply(lines: CartItem[], fresh: Map<string, Product>): CartRefreshResult {
    const priceChanges: string[] = [];
    const unavailable: CartItem[] = [];
    const replacements = new Map<string, ShopProduct>();
    let weightChanged = false;

    for (const line of lines) {
      const product = fresh.get(productKey(line.clientId, line.product.id));
      if (!product || product.isActive === false) {
        // Gone: the stored copy stays, marked so the checkout blocks it.
        unavailable.push(line);
        replacements.set(line.id, { ...line.product, inStock: false });
        continue;
      }

      const now = toShopProduct(product, line.product.isFavorite);
      replacements.set(line.id, now);
      if (now.inStock === false) {
        unavailable.push(line);
      }

      const before = unitPriceOf(line.product, line.discountPercent);
      const after = unitPriceOf(now);
      if (Math.abs(after - before) > 0.005) {
        priceChanges.push(`Price of ${now.code || line.product.code} changed from ${formatEuro(before)} to ${formatEuro(after)}`);
      }
      weightChanged ||= (now.weight ?? '') !== (line.product.weight ?? '');
    }

    this.cart.replaceProducts(replacements);

    return {
      priceChanges,
      unavailable: unavailable.map(line => this.cart.cartItems().find(item => item.id === line.id) ?? line),
      weightChanged
    };
  }
}

function productKey(clientId: number | undefined, productId: number): string {
  return `${clientId ?? 'self'}:${productId}`;
}
