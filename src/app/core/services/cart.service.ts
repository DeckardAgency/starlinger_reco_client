import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, distinctUntilChanged } from 'rxjs';
import { ShopProduct } from '@core/models/shop-product.model';
import { Order } from '@core/models/order.model';
import { AuthService } from '@core/auth/auth.service';
import { CART_STORAGE_KEY } from '@core/auth/session-storage-keys';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { OrderLimitService } from '@core/services/http/order-limit.service';
import { USER_ROLES } from '@core/models/auth.model';

export interface CartItem {
  id: string;
  product: ShopProduct;
  quantity: number;
  isFavorite: boolean;
  discountPercent: number;
  // Client-agent flow: the managed client this line is ordered on behalf of.
  clientId?: number;
  clientName?: string;
  clientCode?: string;
}

const STORAGE_KEY = CART_STORAGE_KEY;
// Fallback ceiling per cart line: keeps typos (e.g. an extra digit) from
// producing million-piece orders when a product defines no limit of its own.
const MAX_LINE_QTY = 999999;
/** The old shop's order-limit window (OrderQuantityLimit::WINDOW_DAYS in the API). */
const ORDER_WINDOW_DAYS = 14;

/** Per-line maximum: the product's own order limit when set, else the sanity cap. */
function lineMax(product: { quoteItemLimit?: number | null }): number {
    return product.quoteItemLimit && product.quoteItemLimit > 0 ? product.quoteItemLimit : MAX_LINE_QTY;
}

/** Limit-capped product, as far as the cart needs it. */
type LimitedProduct = { id: number; quoteItemLimit?: number | null };

@Injectable({
  providedIn: 'root'
})
export class CartService {
  private auth = inject(AuthService);
  private agentSelection = inject(AgentClientSelectionService);
  private notification = inject(NotificationService);
  private orderLimits = inject(OrderLimitService);
  // Must be initialized before _cartItems: loadFromStorage() depends on it.
  // localStorage does not exist during SSR: reads/writes are explicit no-ops there.
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private _isCartOpen = signal(false);
  private _cartItems = signal<CartItem[]>(this.loadFromStorage());

  readonly isCartOpen = this._isCartOpen.asReadonly();
  readonly cartItems = this._cartItems.asReadonly();

  constructor() {
    // The cart belongs to the signed-in user: drop it when their session ends (logout,
    // forced logout, idle timeout) so the next person on this browser starts empty.
    (this.auth.sessionEnded$ ?? EMPTY)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.discard();
        this.orderLimits.clear();
      });

    // What the company ordered in the last 14 days caps each line (old shop rule).
    if (this.isBrowser) {
      (this.auth.isAuthenticated$ ?? EMPTY)
        .pipe(takeUntilDestroyed())
        .subscribe(authenticated => {
          if (authenticated && !this.isAgentUser()) {
            this.orderLimits.load();
          }
        });
      // The current selection too (restored from storage), not only later changes.
      (this.agentSelection.selectedClient$ ?? EMPTY)
        .pipe(distinctUntilChanged((a, b) => a?.id === b?.id), takeUntilDestroyed())
        .subscribe(client => {
          if (client) {
            this.orderLimits.load(client.id);
          }
        });
    }
  }

  /**
   * Most a line may hold: the product's order limit minus what the company
   * (an agent's customer: clientId) ordered of it within the last 14 days, as
   * the old shop's cart does. Products without a limit: the sanity cap.
   */
  maxQuantity(product: LimitedProduct, clientId: number | undefined = this.selectedClientId()): number {
    if (!product.quoteItemLimit || product.quoteItemLimit <= 0) {
      return MAX_LINE_QTY;
    }
    return Math.max(0, product.quoteItemLimit - this.orderLimits.ordered(product.id, clientId));
  }

  /** Reload what the companies ordered in the window, e.g. after an order was placed. */
  refreshOrderLimits(): void {
    this.orderLimits.refresh();
  }

  /** The customer an agent orders for right now; undefined for everyone else. */
  private selectedClientId(): number | undefined {
    return this.isAgentUser() ? this.agentSelection.getSelectedClient()?.id : undefined;
  }

  get itemCount(): number {
    return this._cartItems().reduce((sum, item) => sum + item.quantity, 0);
  }

  openCart(): void {
    this._isCartOpen.set(true);
  }

  closeCart(): void {
    this._isCartOpen.set(false);
  }

  /** Whether the current user is a client agent (orders on behalf of managed clients). */
  isAgentUser(): boolean {
    return this.auth.hasRole(USER_ROLES.CLIENT_AGENT);
  }

  /**
   * Add a product to the cart. For client agents, the currently-selected managed
   * client is stamped onto the line (and a selection is mandatory). Lines are
   * de-duplicated by product AND client, so the same product for two clients
   * becomes two separate lines.
   *
   * @returns true if added, false if blocked (out-of-stock product, or an agent
   *          with no customer selected).
   */
  addItem(product: ShopProduct, quantity: number = 1): boolean {
    // Out-of-stock products cannot be ordered; the API rejects them at submit too.
    if (product.inStock === false) {
      this.notification.warning(`${product.code} is currently not available.`);
      return false;
    }

    const client = this.agentSelection.getSelectedClient();

    // Agents must pick a client before adding anything to the cart.
    if (this.isAgentUser() && !client) {
      this.notification.warning('Please select a customer before adding products to cart.');
      return false;
    }

    const clientId = client?.id;

    // If the product has a qtyStep, ensure quantity is at least one step
    // and is rounded up to the nearest multiple
    const step = product.qtyStep || 1;
    const maxQty = this.maxQuantity(product, clientId);
    if (maxQty === 0) {
      this.notification.warning(
        `${product.code}: the maximum of ${product.quoteItemLimit} per ${ORDER_WINDOW_DAYS} days has already been ordered.`
      );
      return false;
    }
    const normalizedQty = Math.min(this.roundUpToStep(Math.max(quantity, step), step), maxQty);
    if (quantity > maxQty) {
      this.notification.warning(maxQty < lineMax(product)
        ? `You can order at most ${maxQty} more of ${product.code} now: the limit is ${product.quoteItemLimit} per ${ORDER_WINDOW_DAYS} days.`
        : `Maximum order quantity for ${product.code} is ${maxQty}.`);
    }

    const existingItem = this._cartItems().find(
      item => item.product.id === product.id && item.clientId === clientId
    );

    if (existingItem) {
      this._cartItems.update(items =>
        items.map(item =>
          item.id === existingItem.id
            ? { ...item, quantity: Math.min(this.roundUpToStep(item.quantity + normalizedQty, step), maxQty) }
            : item
        )
      );
    } else {
      this._cartItems.update(items => [
        ...items,
        {
          id: `cart-${product.id}-${clientId ?? 'self'}`,
          product,
          quantity: normalizedQty,
          isFavorite: false,
          discountPercent: product.discountPercent || 0,
          ...(client ? { clientId: client.id, clientName: client.name, clientCode: client.code } : {})
        }
      ]);
    }
    this.saveToStorage();
    return true;
  }

  private roundUpToStep(value: number, step: number): number {
    if (step <= 1) return value;
    const remainder = value % step;
    return remainder === 0 ? value : value + (step - remainder);
  }

  updateQuantity(itemId: string, quantity: number): void {
    if (quantity <= 0) {
      this.removeItem(itemId);
      return;
    }

    this._cartItems.update(items =>
      items.map(item => {
        if (item.id !== itemId) return item;
        const step = item.product.qtyStep || 1;
        // A line can never grow past what is left; one already above it is left for
        // the checkout to explain (the API refuses it with the reason).
        const cap = Math.max(this.maxQuantity(item.product, item.clientId), Math.min(item.quantity, quantity));
        const normalized = Math.min(this.roundUpToStep(Math.max(quantity, step), step), cap);
        return { ...item, quantity: normalized };
      })
    );
    this.saveToStorage();
  }

  removeItem(itemId: string): void {
    this._cartItems.update(items => items.filter(item => item.id !== itemId));
    this.saveToStorage();
  }

  toggleFavorite(itemId: string): void {
    this._cartItems.update(items =>
      items.map(item =>
        item.id === itemId ? { ...item, isFavorite: !item.isFavorite } : item
      )
    );
    this.saveToStorage();
  }

  clearCart(): void {
    this._cartItems.set([]);
    this.saveToStorage();
  }

  /**
   * Load items from a draft order into the cart, replacing current cart contents.
   */
  loadFromDraft(order: Order): void {
    const items: CartItem[] = (order.items || []).map(item => {
      // Per-item delegation may be present on agent drafts (order:read serializes it).
      const oboc = (item as { onBehalfOfClient?: { id: number; name: string; code: string } }).onBehalfOfClient;
      return {
        id: `cart-${item.product.id}-${oboc?.id ?? 'self'}`,
        product: {
          id: item.product.id,
          code: item.product.partNo || '',
          name: item.product.name || '',
          price: item.unitPrice || item.product.price || 0,
          image: '',
          isFavorite: false,
          group: '',
          qtyStep: item.product.qtyStep ?? null,
          // Order lines carry no stock info; the checkout and the API re-check it.
          inStock: true
        },
        quantity: item.quantity,
        isFavorite: false,
        discountPercent: 0,
        ...(oboc ? { clientId: oboc.id, clientName: oboc.name, clientCode: oboc.code } : {})
      };
    });
    this._cartItems.set(items);
    this.saveToStorage();
  }

  /** Empty the cart in memory and remove (not just blank) its persisted copy. */
  private discard(): void {
    this._cartItems.set([]);
    this._isCartOpen.set(false);
    if (!this.isBrowser) {
      return;
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch { /* storage unavailable */ }
  }

  private saveToStorage(): void {
    if (!this.isBrowser) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._cartItems()));
    } catch { /* storage unavailable */ }
  }

  private loadFromStorage(): CartItem[] {
    if (!this.isBrowser) {
      return [];
    }
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      const items: CartItem[] = data ? JSON.parse(data) : [];
      // Persisted carts may predate the quantity cap or the stock flag, so normalize on restore.
      return items.map(item => ({
        ...item,
        product: { ...item.product, inStock: item.product.inStock ?? true },
        quantity: Math.min(Math.max(item.quantity, 1), lineMax(item.product))
      }));
    } catch {
      return [];
    }
  }
}
