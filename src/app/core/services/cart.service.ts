import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, distinctUntilChanged, filter, fromEvent } from 'rxjs';
import { ShopProduct } from '@core/models/shop-product.model';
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
  /** That client pays no VAT (as known when the line was added). */
  clientVatExempt?: boolean;
}

/** The customer a line is ordered for (client agents). */
export interface CartClient {
  id: number;
  name: string;
  code?: string | null;
  vatExempt?: boolean;
}

/**
 * What adding a product did. `added` is what the line grew by: the requested quantity
 * (on the order step), less when the order limit leaves less room, 0 when nothing fits.
 */
export interface AddLineResult {
  /** Why nothing was added; undefined when the product could be added (even if 0 fitted). */
  refused?: 'out-of-stock' | 'no-customer' | 'limit-used-up';
  requested: number;
  added: number;
  /** Most the line may hold now: the order limit minus the company's last 14 days. */
  maxQuantity: number;
}

/** How the cart is stored: its lines and the key of this cart content (see cartKey). */
interface StoredCart {
  key: string | null;
  items: CartItem[];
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
  // localStorage does not exist during SSR: reads/writes are explicit no-ops there.
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private _isCartOpen = signal(false);
  private _cartItems = signal<CartItem[]>([]);
  private _cartKey = signal<string | null>(null);

  readonly isCartOpen = this._isCartOpen.asReadonly();
  readonly cartItems = this._cartItems.asReadonly();
  /**
   * Identifies this cart content towards the API: a new key whenever a line is added,
   * changed or removed, none for an empty cart or after an order. The checkout sends
   * it, and the API places one cart once (a lost response or a second tab gets the
   * orders already placed from it). New prices do not change the content.
   */
  readonly cartKey = this._cartKey.asReadonly();

  constructor() {
    this.restore();

    // The cart belongs to the signed-in user: drop it when their session ends (logout,
    // forced logout, idle timeout) so the next person on this browser starts empty.
    (this.auth.sessionEnded$ ?? EMPTY)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.discard();
        this.orderLimits.clear();
      });

    if (this.isBrowser) {
      // All tabs share one cart: what another tab did (added a line, placed the order
      // and emptied the cart) is taken over here, so no tab keeps a cart that is gone.
      fromEvent<StorageEvent>(window, 'storage')
        .pipe(
          filter(event => event.key === STORAGE_KEY || event.key === null),
          takeUntilDestroyed()
        )
        .subscribe(() => this.restore());

      // What the company ordered in the last 14 days caps each line (old shop rule).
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
   * client is stamped onto the line (and a selection is mandatory), unless the line's
   * customer is given (an order repeated). Lines are de-duplicated by product AND
   * client, so the same product for two clients becomes two separate lines.
   *
   * @returns true if added, false if blocked (out-of-stock product, or an agent
   *          with no customer selected).
   */
  addItem(product: ShopProduct, quantity: number = 1, client?: CartClient): boolean {
    const result = this.addLine(product, quantity, client);
    switch (result.refused) {
      case 'out-of-stock':
        // Out-of-stock products cannot be ordered; the API rejects them at submit too.
        this.notification.warning(`${product.code} is currently not available.`);
        return false;
      case 'no-customer':
        this.notification.warning('Please select a customer before adding products to cart.');
        return false;
      case 'limit-used-up':
        this.notification.warning(
          `${product.code}: the maximum of ${product.quoteItemLimit} per ${ORDER_WINDOW_DAYS} days has already been ordered.`
        );
        return false;
    }
    if (quantity > result.maxQuantity) {
      this.notification.warning(result.maxQuantity < lineMax(product)
        ? `You can order at most ${result.maxQuantity} more of ${product.code} now: the limit is ${product.quoteItemLimit} per ${ORDER_WINDOW_DAYS} days.`
        : `Maximum order quantity for ${product.code} is ${result.maxQuantity}.`);
    }
    return true;
  }

  /**
   * addItem without the messages: the same checks (stock, customer, order step, the
   * 14-day order limit), reported back to a caller that adds many lines at once.
   */
  addLine(product: ShopProduct, quantity: number = 1, client?: CartClient): AddLineResult {
    // If the product has a qtyStep, ensure quantity is at least one step
    // and is rounded up to the nearest multiple
    const step = product.qtyStep || 1;
    const requested = this.roundUpToStep(Math.max(quantity, step), step);
    if (product.inStock === false) {
      return { refused: 'out-of-stock', requested, added: 0, maxQuantity: 0 };
    }

    const customer: CartClient | null = client ?? this.agentSelection.getSelectedClient();
    // Agents must pick a client before adding anything to the cart.
    if (this.isAgentUser() && !customer) {
      return { refused: 'no-customer', requested, added: 0, maxQuantity: 0 };
    }
    const clientId = customer?.id;

    const maxQty = this.maxQuantity(product, clientId);
    if (maxQty === 0) {
      return { refused: 'limit-used-up', requested, added: 0, maxQuantity: 0 };
    }
    const normalizedQty = Math.min(requested, maxQty);

    const existingItem = this._cartItems().find(
      item => item.product.id === product.id && item.clientId === clientId
    );

    if (existingItem) {
      const quantityNow = Math.min(this.roundUpToStep(existingItem.quantity + normalizedQty, step), maxQty);
      const added = Math.max(0, quantityNow - existingItem.quantity);
      if (added > 0) {
        // The product as it was just loaded (today's price) replaces the line's copy.
        this.commit(
          this._cartItems().map(item => item.id === existingItem.id
            ? {
              ...item,
              quantity: quantityNow,
              product: { ...product, isFavorite: item.product.isFavorite },
              discountPercent: product.discountPercent || 0
            }
            : item),
          true
        );
      }
      return { requested, added, maxQuantity: maxQty };
    }

    this.commit([
      ...this._cartItems(),
      {
        id: `cart-${product.id}-${clientId ?? 'self'}`,
        product,
        quantity: normalizedQty,
        isFavorite: false,
        discountPercent: product.discountPercent || 0,
        ...(customer ? { clientId: customer.id, clientName: customer.name, clientCode: customer.code ?? '' } : {}),
        ...(customer?.vatExempt !== undefined ? { clientVatExempt: customer.vatExempt } : {})
      }
    ], true);
    return { requested, added: normalizedQty, maxQuantity: maxQty };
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

    let changed = false;
    const items = this._cartItems().map(item => {
      if (item.id !== itemId) return item;
      const step = item.product.qtyStep || 1;
      // A line can never grow past what is left; one already above it is left for
      // the checkout to explain (the API refuses it with the reason).
      const cap = Math.max(this.maxQuantity(item.product, item.clientId), Math.min(item.quantity, quantity));
      const normalized = Math.min(this.roundUpToStep(Math.max(quantity, step), step), cap);
      changed = normalized !== item.quantity;
      return { ...item, quantity: normalized };
    });
    this.commit(items, changed);
  }

  removeItem(itemId: string): void {
    this.removeItems([itemId]);
  }

  /** Take several lines out at once, e.g. the products that are no longer available. */
  removeItems(itemIds: string[]): void {
    const items = this._cartItems().filter(item => !itemIds.includes(item.id));
    this.commit(items, items.length !== this._cartItems().length);
  }

  /**
   * The lines' products as the API has them now (price, stock, weight ...), keyed by
   * line id. Which products, for whom and how many stays the same, so does the key.
   */
  replaceProducts(products: ReadonlyMap<string, ShopProduct>): void {
    if (products.size === 0) {
      return;
    }
    this.commit(this._cartItems().map(item => {
      const product = products.get(item.id);
      return product
        ? { ...item, product: { ...product, isFavorite: item.product.isFavorite }, discountPercent: product.discountPercent || 0 }
        : item;
    }), false);
  }

  /**
   * Marks the lines of these products as not orderable (the API named them as no
   * longer available): the checkout blocks them until they are removed.
   *
   * @returns the lines concerned
   */
  markUnavailable(productIds: number[]): CartItem[] {
    const concerned = (item: CartItem) => productIds.includes(item.product.id);
    if (this._cartItems().some(concerned)) {
      this.commit(this._cartItems().map(item =>
        concerned(item) ? { ...item, product: { ...item.product, inStock: false } } : item
      ), false);
    }
    return this._cartItems().filter(concerned);
  }

  toggleFavorite(itemId: string): void {
    this.commit(this._cartItems().map(item =>
      item.id === itemId ? { ...item, isFavorite: !item.isFavorite } : item
    ), false);
  }

  /** Empty the cart, e.g. once its order is placed: the next cart gets a new key. */
  clearCart(): void {
    this.commit([], true);
  }

  /** New lines; a new key when the content changed, none for an empty cart. */
  private commit(items: CartItem[], contentChanged: boolean): void {
    this._cartItems.set(items);
    if (items.length === 0) {
      this._cartKey.set(null);
    } else if (contentChanged || this._cartKey() === null) {
      this._cartKey.set(newCartKey());
    }
    this.saveToStorage();
  }

  /** Empty the cart in memory and remove (not just blank) its persisted copy. */
  private discard(): void {
    this._cartItems.set([]);
    this._cartKey.set(null);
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
      const cart: StoredCart = { key: this._cartKey(), items: this._cartItems() };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch { /* storage unavailable */ }
  }

  /** Takes the stored cart over (page load, or another tab changed it). */
  private restore(): void {
    const { key, items } = this.loadFromStorage();
    this._cartItems.set(items);
    this._cartKey.set(items.length > 0 ? key ?? newCartKey() : null);
    // A cart stored before it had a key keeps the one it got now, in every tab.
    if (items.length > 0 && key === null) {
      this.saveToStorage();
    }
  }

  private loadFromStorage(): StoredCart {
    if (!this.isBrowser) {
      return { key: null, items: [] };
    }
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      const parsed: unknown = data ? JSON.parse(data) : null;
      // Carts stored before the key existed are a plain array of lines.
      const stored = (Array.isArray(parsed) ? { key: null, items: parsed } : parsed ?? { key: null, items: [] }) as StoredCart;
      // Persisted carts may predate the quantity cap or the stock flag, so normalize on restore.
      return {
        key: typeof stored.key === 'string' ? stored.key : null,
        items: (Array.isArray(stored.items) ? stored.items : []).map(item => ({
          ...item,
          product: { ...item.product, inStock: item.product.inStock ?? true },
          quantity: Math.min(Math.max(item.quantity, 1), lineMax(item.product))
        }))
      };
    } catch {
      return { key: null, items: [] };
    }
  }
}

/** A random UUID (v4). crypto.randomUUID exists only on https and localhost. */
function newCartKey(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
