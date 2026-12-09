import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, catchError, firstValueFrom, forkJoin, map, of, switchMap, throwError } from 'rxjs';
import { CartClient, CartService } from '@core/services/cart.service';
import { ProductService } from '@core/services/http/product.service';
import { OrderLimitService } from '@core/services/http/order-limit.service';
import { AlertService } from '@core/services/alert.service';
import { NotificationService } from '@core/services/notification.service';
import { LoggerService } from '@core/services/logger.service';
import { Order, OrderItem } from '@core/models/order.model';
import { Product } from '@core/models/product.model';
import { toShopProduct } from '@core/models/shop-product.mapper';

/** The old shop's texts (CustomerController::dashboardRepeatOrderAction). */
export const ORDER_TO_CART_TEXTS = {
  added: 'Product/s have been added to cart.',
  failed: 'Failed to add products:',
  notAvailable: 'This product is not available any more',
  notForAccount: 'Product is not available for your account',
  maxAlreadyAdded: 'You have already added max quantity',
  quantityLeft: (left: number) => `Requested quantity is not available any more. Max quantity left to add is: ${left}`
} as const;

/** What adding an order's lines to the cart did. */
export interface OrderToCartResult {
  /** Lines added in full or in part. */
  added: number;
  /** "<name> - <reason>" for every line that was skipped or added with less. */
  failed: string[];
}

/** The products a set of lines needs, per customer; null = that customer's products could not be read. */
type ProductsByClient = Map<number | undefined, Map<number, Product> | null>;

/**
 * Puts the lines of an order (repeat order) or a draft into the cart, as the old shop's
 * "Repeat order" does: merged into the current cart at today's prices, each line through
 * the cart's normal add path (stock, order step, the 14-day order limit), each line for
 * the customer it was ordered for (client agents). Lines that cannot be added, or only
 * in part, are reported with the old shop's reasons; then the cart opens.
 */
@Injectable({ providedIn: 'root' })
export class OrderToCartService {
  private cart = inject(CartService);
  private products = inject(ProductService);
  private orderLimits = inject(OrderLimitService);
  private alert = inject(AlertService);
  private notification = inject(NotificationService);
  private router = inject(Router);
  private readonly logger = inject(LoggerService).createLogger('OrderToCartService');

  /** Adds the order's lines, tells the customer what was added and opens the cart. */
  async addToCart(order: Order): Promise<OrderToCartResult | null> {
    let result: OrderToCartResult;
    try {
      result = await firstValueFrom(this.addLines(order));
    } catch {
      this.notification.error('The products could not be added to the cart. Please try again.');
      return null;
    }
    await this.report(result);
    this.router.navigate(['/customer/shop/products']);
    this.cart.openCart();
    return result;
  }

  /** Adds the order's lines to the cart and reports per line. */
  addLines(order: Order): Observable<OrderToCartResult> {
    const lines = (order.items ?? []).filter(item => item.product?.id);
    const clientOf = (item: OrderItem): CartClient | undefined => this.customerOf(item, order);
    // An agent orders for customers only: a line without one cannot go into the cart.
    const orderable = this.cart.isAgentUser() ? lines.filter(item => clientOf(item)) : lines;
    if (orderable.length === 0) {
      return of({ added: 0, failed: lines.map(item => `${nameOf(item)} - ${ORDER_TO_CART_TEXTS.notForAccount}`) });
    }

    return this.loadProducts(orderable, clientOf).pipe(map(productsByClient => {
      const result: OrderToCartResult = { added: 0, failed: [] };
      for (const item of lines) {
        const client = clientOf(item);
        const name = nameOf(item);
        const products = orderable.includes(item) ? productsByClient.get(client?.id) : null;
        if (products === null || products === undefined) {
          result.failed.push(`${name} - ${ORDER_TO_CART_TEXTS.notForAccount}`);
          continue;
        }
        const product = products.get(item.product.id);
        if (!product || product.isActive === false) {
          result.failed.push(`${name} - ${ORDER_TO_CART_TEXTS.notAvailable}`);
          continue;
        }

        const shopProduct = toShopProduct(product);
        const added = this.cart.addLine(shopProduct, item.quantity, client);
        const label = shopProduct.name || shopProduct.code;
        if (added.refused === 'out-of-stock') {
          result.failed.push(`${label} - ${ORDER_TO_CART_TEXTS.notAvailable}`);
        } else if (added.refused === 'no-customer') {
          result.failed.push(`${label} - ${ORDER_TO_CART_TEXTS.notForAccount}`);
        } else if (added.refused === 'limit-used-up') {
          result.failed.push(`${label} - ${ORDER_TO_CART_TEXTS.quantityLeft(0)}`);
        } else if (added.added === 0) {
          result.failed.push(`${label} - ${ORDER_TO_CART_TEXTS.maxAlreadyAdded}`);
        } else {
          result.added++;
          if (added.added < added.requested) {
            result.failed.push(`${label} - ${ORDER_TO_CART_TEXTS.quantityLeft(added.added)}`);
          }
        }
      }
      return result;
    }));
  }

  /** "Product/s have been added to cart." and, as in the old shop, what could not be added. */
  private async report(result: OrderToCartResult): Promise<void> {
    if (result.failed.length === 0) {
      if (result.added > 0) {
        this.notification.success(ORDER_TO_CART_TEXTS.added);
      }
      return;
    }
    const failed = [ORDER_TO_CART_TEXTS.failed, ...result.failed];
    if (result.added > 0) {
      await this.alert.warning([ORDER_TO_CART_TEXTS.added, ...failed].join('\n'), 'Cart');
    } else {
      await this.alert.error(failed.join('\n'), 'Failed');
    }
  }

  /**
   * The customer a line was ordered for. Client agents only: everyone else orders for
   * their own company, whatever the order says.
   */
  private customerOf(item: OrderItem, order: Order): CartClient | undefined {
    if (!this.cart.isAgentUser()) {
      return undefined;
    }
    const client = item.onBehalfOfClient ?? order.onBehalfOfClient ?? null;
    return client ? { id: client.id, name: client.name, code: client.code } : undefined;
  }

  /**
   * Today's products of the lines, priced per customer, once each customer's order
   * limits are known. A customer whose products cannot be read for this account
   * (403/404) gets null.
   */
  private loadProducts(lines: OrderItem[], clientOf: (item: OrderItem) => CartClient | undefined): Observable<ProductsByClient> {
    const idsByClient = new Map<number | undefined, number[]>();
    for (const item of lines) {
      const clientId = clientOf(item)?.id;
      const ids = idsByClient.get(clientId) ?? [];
      if (!ids.includes(item.product.id)) {
        ids.push(item.product.id);
      }
      idsByClient.set(clientId, ids);
    }

    const perClient = [...idsByClient].map(([clientId, ids]) =>
      this.orderLimits.ensureLoaded(clientId).pipe(
        switchMap(() => forkJoin(chunks(ids).map(chunk => this.products.getProductsByIds(chunk, clientId)))),
        map(pages => {
          const products = new Map<number, Product>();
          pages.forEach(page => (page.member ?? []).forEach(product => products.set(product.id, product)));
          return [clientId, products] as const;
        }),
        catchError((error: unknown) => {
          if (error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404)) {
            return of([clientId, null] as const);
          }
          this.logger.error('The products of the order could not be loaded:', error);
          return throwError(() => error);
        })
      )
    );

    return forkJoin(perClient).pipe(map(entries => new Map(entries)));
  }
}

function nameOf(item: OrderItem): string {
  return item.product.name || item.product.partNo;
}

/** Ids in pages of 100, the most the products API returns at once. */
function chunks(ids: number[]): number[][] {
  const pages: number[][] = [];
  for (let start = 0; start < ids.length; start += 100) {
    pages.push(ids.slice(start, start + 100));
  }
  return pages;
}
