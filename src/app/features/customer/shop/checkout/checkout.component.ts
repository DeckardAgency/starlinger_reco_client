import { Component, ChangeDetectionStrategy, signal, computed, inject, OnInit, OnDestroy, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Params, Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { BreadcrumbsComponent, BreadcrumbItem } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { QuantitySelectorComponent } from '@app/ui-kit/molecules/quantity-selector/quantity-selector.component';
import { FavoriteButtonComponent } from '@app/ui-kit/atoms/favorite-button/favorite-button.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { ToastComponent } from '@app/ui-kit/molecules/toast/toast.component';
import { CartService } from '@core/services/cart.service';
import { CART_CHANGED_MESSAGE, CartRefreshResult, CartRefreshService } from '@core/services/cart-refresh.service';
import { WishlistService } from '@core/services/wishlist.service';
import { OrderService } from '@core/services/http/order.service';
import { NotificationService } from '@core/services/notification.service';
import { AddressService } from '@core/services/http/address.service';
import { DeliveryCostService } from '@core/services/http/delivery-cost.service';
import { PaymentTypeService } from '@core/services/http/payment-type.service';
import { DeliveryTypeService } from '@core/services/http/delivery-type.service';
import { AuthService } from '@core/auth/auth.service';
import { VatLabelService } from '@core/services/vat-label.service';
import { BudgetService } from '@core/services/budget.service';
import { USER_ROLES } from '@core/models/auth.model';
import { ClientAddress } from '@core/models/client.model';
import { CheckoutChangedGroup, CheckoutPayload, CheckoutResponse, UnavailableProduct } from '@core/models/order.model';
import { ShopProduct } from '@core/models/shop-product.model';
import { unitPriceOf } from '@core/models/shop-product.mapper';
import { LoggerService } from '@services/logger.service';
import { formatEuro } from '@utils/format-utils';
import { lineAmount, roundCents, sumCents } from '@utils/money-utils';
import { wishlistEntryFor } from '@core/models/wishlist.model';

export interface CheckoutItem {
  id: string;
  product: ShopProduct;
  quantity: number;
  discount: number;
  isFavorite: boolean;
  clientId?: number;
  clientName?: string;
  clientCode?: string;
}

/** Group key of the lines ordered for the logged-in user's own company. */
export const OWN_COMPANY_GROUP = -1;

/** The cart lines that become ONE order: a managed client's lines (agents) or the whole cart. */
export interface CheckoutGroup {
  /** Managed client id, or OWN_COMPANY_GROUP (-1) for the user's own company. */
  clientId: number;
  clientName: string;
  clientCode: string;
  items: CheckoutItem[];
}

/** Address + delivery-cost state of one checkout group, keyed by CheckoutGroup.clientId. */
export interface GroupCheckoutState {
  /** Active delivery addresses the user can ship this group to. */
  addresses: ClientAddress[];
  selectedShippingAddressId: number | null;
  shippingAddressText: string;
  billingAddressId: number | null;
  billingAddressText: string;
  countryId: number | null;
  shippingCost: number;
  /** True while the addresses are being fetched or the delivery cost is being calculated. */
  loading: boolean;
  /** True when the delivery cost could not be calculated (blocks order placement). */
  error: boolean;
  /** True when the addresses could not be loaded: not the same as having none on file. */
  addressLoadFailed: boolean;
}

/** State of a group whose addresses have not been loaded yet. */
const PENDING_GROUP_STATE: GroupCheckoutState = {
  addresses: [],
  selectedShippingAddressId: null,
  shippingAddressText: '',
  billingAddressId: null,
  billingAddressText: '',
  countryId: null,
  shippingCost: 0,
  loading: true,
  error: false,
  addressLoadFailed: false
};

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    BreadcrumbsComponent,
    QuantitySelectorComponent,
    FavoriteButtonComponent,
    IconComponent,
    ToastComponent
  ],
  templateUrl: './checkout.component.html',
  styleUrls: ['./checkout.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CheckoutComponent implements OnInit, OnDestroy {
  private readonly logger = inject(LoggerService).createLogger('CheckoutComponent');

  private router = inject(Router);
  private cartService = inject(CartService);
  private cartRefresh = inject(CartRefreshService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private wishlistService = inject(WishlistService);
  private orderService = inject(OrderService);
  private notification = inject(NotificationService);
  private addressService = inject(AddressService);
  private deliveryCostService = inject(DeliveryCostService);
  private paymentTypeService = inject(PaymentTypeService);
  private deliveryTypeService = inject(DeliveryTypeService);
  private authService = inject(AuthService);
  private budgetService = inject(BudgetService);
  private vatLabel = inject(VatLabelService);

  isPlacingOrder = signal(false);
  orderError = signal<string | null>(null);
  showToast = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error'>('success');
  selectedPaymentTypeId = signal<number | null>(null);
  selectedDeliveryTypeId = signal<number | null>(null);
  /** The delivery types have loaded (or failed to): delivery can be priced. */
  private deliveryTypesSettled = false;

  /**
   * Per-group address/delivery state keyed by CheckoutGroup.clientId. Agents get
   * one entry per managed client (+ -1 for own-company lines); everyone else a
   * single -1 entry for the whole cart.
   */
  groupStates = signal<Record<number, GroupCheckoutState>>({});

  /** The delivery-cost request in flight per group, so a newer one can replace it. */
  private deliveryCostRequests = new Map<number, Subscription>();

  breadcrumbItems: BreadcrumbItem[] = [
    { label: 'Cart', route: '/customer/shop/cart' }
  ];

  // Reactively derive from cart service so items always stay in sync
  cartItems = computed<CheckoutItem[]>(() =>
    this.cartService.cartItems().map(item => ({
      id: item.id,
      product: item.product,
      quantity: item.quantity,
      discount: item.product.discountPercent || item.discountPercent || 0,
      isFavorite: item.isFavorite,
      clientId: item.clientId,
      clientName: item.clientName,
      clientCode: item.clientCode
    }))
  );

  /** Client agents review the order grouped into a section per managed client. */
  get isAgent(): boolean {
    return this.authService.hasRole(USER_ROLES.CLIENT_AGENT);
  }

  /** Per-client grouping of the checkout items for the agent view. */
  groupedByClient = computed<CheckoutGroup[]>(() => {
    const groups = new Map<number, CheckoutGroup>();
    for (const item of this.cartItems()) {
      const key = item.clientId ?? OWN_COMPANY_GROUP;
      const g = groups.get(key)
        ?? {
          clientId: key,
          clientName: item.clientName ?? 'My Company',
          clientCode: item.clientCode ?? '',
          items: []
        };
      g.items.push(item);
      groups.set(key, g);
    }
    return Array.from(groups.values());
  });

  /**
   * The groups this checkout produces orders for: agents place one order per
   * client group, everyone else a single order for the whole cart. Addresses and
   * delivery costs are resolved per group so both modes share one code path.
   */
  checkoutGroups = computed<CheckoutGroup[]>(() =>
    this.isAgent
      ? this.groupedByClient()
      : [{ clientId: OWN_COMPANY_GROUP, clientName: 'My Company', clientCode: '', items: this.cartItems() }]
  );

  /** Each checkout group paired with its address/delivery state (pending until loaded). */
  groupViews = computed(() =>
    this.checkoutGroups().map(group => ({
      group,
      state: this.groupStates()[group.clientId] ?? PENDING_GROUP_STATE
    }))
  );

  // Single-address (non-agent) sidebar bindings: the own-company group's state.
  private ownGroupState = computed(() => this.groupStates()[OWN_COMPANY_GROUP] ?? PENDING_GROUP_STATE);
  availableShippingAddresses = computed(() => this.ownGroupState().addresses);
  selectedShippingAddressId = computed(() => this.ownGroupState().selectedShippingAddressId);
  shippingAddress = computed(() => this.ownGroupState().shippingAddressText);
  billingAddress = computed(() => this.ownGroupState().billingAddressText);

  internalReference = signal('');

  /** Sum of the groups' shipping costs (a single group's cost for non-agents). */
  shippingCost = computed(() =>
    this.groupViews().reduce((sum, { state }) => sum + state.shippingCost, 0)
  );
  isLoadingShipping = computed(() => this.groupViews().some(({ state }) => state.loading));
  // True when any group's delivery cost could not be calculated. We must NOT show
  // €0 (it understates the total) and must block order placement until resolved.
  deliveryCostError = computed(() => this.groupViews().some(({ state }) => state.error));
  /** True when any group's addresses could not be loaded. */
  addressLoadFailed = computed(() => this.groupViews().some(({ state }) => state.addressLoadFailed));

  /** First cart line whose product is out of stock; the API rejects such orders. */
  unavailableItem = computed(() => this.cartItems().find(item => item.product.inStock === false) ?? null);

  /**
   * All required selections are present. Mirrors the fields sent by onPlaceOrder
   * (a shipping address per group, payment type, delivery type) plus a non-empty
   * cart, no out-of-stock line and a successfully calculated shipping cost for
   * every group.
   */
  isCheckoutValid = computed(() =>
    this.cartItems().length > 0 &&
    this.unavailableItem() === null &&
    this.selectedPaymentTypeId() != null &&
    this.selectedDeliveryTypeId() != null &&
    this.groupViews().every(({ state }) =>
      state.selectedShippingAddressId != null &&
      state.shippingAddressText.trim().length > 0 &&
      !state.error &&
      !state.loading
    )
  );

  /**
   * Why "Place order" is disabled, or null when the order can be placed. Shown under
   * the button, because a bare disabled button does not explain itself (the most
   * common cause is a company with no delivery address on file).
   */
  checkoutBlockedReason = computed<string | null>(() => {
    if (this.isCheckoutValid() || this.isLoadingShipping() || this.cartItems().length === 0) {
      return null;
    }
    const unavailable = this.unavailableItem();
    if (unavailable) {
      return `${unavailable.product.code} is currently not available. Remove it from the cart to place the order.`;
    }
    if (this.addressLoadFailed()) {
      return 'The delivery addresses could not be loaded. Please try again.';
    }
    if (this.deliveryCostError()) {
      return 'Shipping cost could not be calculated. Please review your delivery address before placing the order.';
    }
    const missingAddress = this.groupViews().some(({ state }) =>
      state.selectedShippingAddressId == null || state.shippingAddressText.trim().length === 0
    );
    if (missingAddress) {
      return this.isAgent
        ? 'A customer in your cart has no active delivery address. Please ask your Starlinger contact to add one before placing the order.'
        : 'Your company has no active delivery address yet. Please ask your administrator to add one before placing an order.';
    }
    if (this.selectedPaymentTypeId() == null || this.selectedDeliveryTypeId() == null) {
      return 'No payment or delivery method is available right now. Please try again later or contact support.';
    }
    return null;
  });

  itemCount = computed(() => this.cartItems().reduce((sum, item) => sum + item.quantity, 0));

  totalWeight = computed(() => this.weightOf(this.cartItems()));

  subtotal = computed(() => this.subtotalOf(this.cartItems()));

  /** "Total value without 20 % VAT", or "Total value" when no company ordered for pays VAT. */
  totalLabel = computed(() => this.vatLabel.totalLabel(this.cartService.cartItems()));

  /**
   * Net total: items + delivery, as the old shop shows it. VAT is never added in the
   * webshop (product decision, 7 Dec 2026); the label says "without 20 % VAT" only
   * when a company ordered for pays VAT (see totalLabel).
   */
  total = computed(() => {
    const sub = this.subtotal();
    return sub > 0 ? roundCents(sub + this.shippingCost()) : 0;
  });

  /** Most this line may hold now (order limit minus the company's last 14 days); never below what it holds. */
  maxQuantity(item: {product: ShopProduct; quantity: number; clientId?: number}): number {
    return Math.max(this.cartService.maxQuantity(item.product, item.clientId), item.quantity);
  }

  getOriginalPrice(item: CheckoutItem): number {
    return item.product.price;
  }

  getDiscountedPrice(item: CheckoutItem): number {
    return unitPriceOf(item.product, item.discount);
  }

  /** Unit price x quantity, rounded to cents per line as the API charges it. */
  getItemTotal(item: CheckoutItem): number {
    return lineAmount(this.getDiscountedPrice(item), item.quantity);
  }

  /** Shipping weight (kg) of a set of lines; the delivery cost is priced per group. */
  weightOf(items: CheckoutItem[]): number {
    return items.reduce((sum, item) => {
      const weight = this.deliveryCostService.parseWeight(item.product.weight);
      return sum + (weight * item.quantity);
    }, 0);
  }

  private subtotalOf(items: CheckoutItem[]): number {
    return sumCents(items.map(item => this.getItemTotal(item)));
  }

  /** What the checkout shows for one order: its net lines plus its net delivery charge. */
  private groupTotal(items: CheckoutItem[], state: GroupCheckoutState): number {
    return roundCents(this.subtotalOf(items) + state.shippingCost);
  }

  onQuantityChange(item: CheckoutItem, quantity: number): void {
    this.cartService.updateQuantity(item.id, quantity);
    this.recalculateDeliveryCost(item);
  }

  onQuantityAdjusted(event: { original: number; adjusted: number; step: number }): void {
    this.toastType.set('success');
    this.toastMessage.set(`Quantity adjusted to ${event.adjusted} to match the minimum step of ${event.step}.`);
    this.showToast.set(true);
  }

  onToastClosed(): void {
    this.showToast.set(false);
  }

  removeItem(item: CheckoutItem): void {
    this.cartService.removeItem(item.id);
    this.recalculateDeliveryCost(item);
  }

  /** Re-prices delivery for the group the changed line belongs to (its weight changed). */
  private recalculateDeliveryCost(item: CheckoutItem): void {
    const groupId = this.isAgent ? (item.clientId ?? OWN_COMPANY_GROUP) : OWN_COMPANY_GROUP;
    this.calculateGroupDeliveryCost(groupId);
  }

  toggleFavorite(item: CheckoutItem): void {
    const wasInWishlist = item.isFavorite;
    this.cartService.toggleFavorite(item.id);

    if (!wasInWishlist) {
      this.wishlistService.addItem(wishlistEntryFor(item.product));
    } else {
      const wishlistItem = this.wishlistService.wishlistItems().find(i => i.productCode === item.product.code);
      if (wishlistItem) {
        this.wishlistService.removeItem(wishlistItem.id);
      }
    }
  }

  onReferenceChange(value: string): void {
    this.internalReference.set(value);
  }

  readonly formatPrice = formatEuro;

  ngOnInit(): void {
    // The cart holds the prices of the moment each product was added: take today's.
    if (this.isBrowser) {
      this.cartRefresh.refresh().subscribe(result => void this.showCartChanges(result));
    }
    for (const group of this.checkoutGroups()) {
      this.loadGroupAddresses(group.clientId);
    }
    this.loadPaymentTypes();
    this.loadDeliveryTypes();
  }

  /**
   * Shows what reloading the cart changed. Delivery is priced again when a weight
   * changed or lines were removed (unless the API just said what it costs).
   */
  private async showCartChanges(result: CartRefreshResult | null, reason?: string, deliveryKnown = false): Promise<void> {
    if (result?.weightChanged && !deliveryKnown) {
      this.recalculateAllDeliveryCosts();
    }
    if (await this.cartRefresh.review(result, reason)) {
      this.recalculateAllDeliveryCosts();
    }
  }

  private recalculateAllDeliveryCosts(): void {
    for (const group of this.checkoutGroups()) {
      this.calculateGroupDeliveryCost(group.clientId);
    }
  }

  /**
   * Loads one group's addresses. The own-company group resolves to the logged-in
   * user's client; an agent's client groups to the managed client (the API serves
   * a managed client's addresses to its agent). Defaults the shipping address to
   * the first active delivery address, which also prices the group's delivery.
   */
  /** Retry of a failed address load, for one group. */
  retryAddresses(groupId: number = OWN_COMPANY_GROUP): void {
    this.loadGroupAddresses(groupId);
  }

  private loadGroupAddresses(groupId: number): void {
    const clientId = groupId === OWN_COMPANY_GROUP
      ? this.authService.getCurrentUser()?.client?.id
      : groupId;
    if (!clientId) {
      this.patchGroupState(groupId, { loading: false });
      return;
    }

    this.patchGroupState(groupId, { loading: true, addressLoadFailed: false });
    this.addressService.getAddressesByClient(clientId).subscribe({
      next: (addresses) => {
        const billing = addresses.find(a => a.isBilling && a.isActive);
        // Multiple delivery addresses are allowed; the user picks one per group.
        const deliveryAddresses = addresses.filter(a => a.isDelivery && a.isActive);
        this.patchGroupState(groupId, {
          addresses: deliveryAddresses,
          billingAddressId: billing?.id ?? null,
          billingAddressText: billing ? this.addressService.formatAddress(billing) : ''
        });

        if (deliveryAddresses.length > 0) {
          this.applyShippingAddress(groupId, deliveryAddresses[0]);
        } else {
          this.patchGroupState(groupId, { loading: false });
        }
      },
      error: (err) => {
        // Without this the spinner ("...") would stick forever on failure.
        this.logger.error('Failed to load shipping addresses:', err);
        this.patchGroupState(groupId, { loading: false, addressLoadFailed: true });
        this.notification.error('Could not load your addresses. Please try again.');
      }
    });
  }

  /** Shipping address picked for a group (the own-company group by default). */
  onShippingAddressChange(addressId: number | string, groupId: number = OWN_COMPANY_GROUP): void {
    const id = Number(addressId);
    const address = this.groupStates()[groupId]?.addresses.find(a => a.id === id);
    if (address) {
      this.applyShippingAddress(groupId, address);
    }
  }

  formatAddressOption(addr: ClientAddress): string {
    return this.addressService.formatAddress(addr);
  }

  private applyShippingAddress(groupId: number, address: ClientAddress): void {
    const countryId = address.country?.id ?? null;
    this.patchGroupState(groupId, {
      selectedShippingAddressId: address.id,
      shippingAddressText: this.addressService.formatAddress(address),
      countryId
    });
    if (countryId) {
      this.calculateGroupDeliveryCost(groupId);
    } else {
      // Delivery is priced per country: without one there is no cost, and 0,00 must not pass for it.
      this.deliveryCostRequests.get(groupId)?.unsubscribe();
      this.patchGroupState(groupId, { error: true, shippingCost: 0, loading: false });
    }
  }

  private patchGroupState(groupId: number, patch: Partial<GroupCheckoutState>): void {
    this.groupStates.update(states => ({
      ...states,
      [groupId]: { ...(states[groupId] ?? PENDING_GROUP_STATE), ...patch }
    }));
  }

  private loadPaymentTypes(): void {
    this.paymentTypeService.getPaymentTypes().subscribe({
      next: (response) => {
        const active = response.member.find(pt => pt.isActive);
        if (active) {
          this.selectedPaymentTypeId.set(active.id);
        }
      },
      error: (err) => this.logger.error('Failed to load payment types:', err)
    });
  }

  private loadDeliveryTypes(): void {
    this.deliveryTypeService.getDeliveryTypes().subscribe({
      next: (response) => {
        const active = response.member.find(dt => dt.isActive);
        if (active) {
          this.selectedDeliveryTypeId.set(active.id);
        }
        this.onDeliveryTypesSettled();
      },
      error: (err) => {
        this.logger.error('Failed to load delivery types:', err);
        this.onDeliveryTypesSettled();
      }
    });
  }

  /**
   * Delivery is priced for the delivery type the order is placed with, so the charge
   * shown is the charge the server calculates (else the checkout answers "Your cart
   * has been changed"). Groups whose country was known earlier are priced now.
   */
  private onDeliveryTypesSettled(): void {
    this.deliveryTypesSettled = true;
    for (const group of this.checkoutGroups()) {
      this.calculateGroupDeliveryCost(group.clientId);
    }
  }

  /** Prices delivery of one group: its shipping country and the weight of its own lines. */
  private calculateGroupDeliveryCost(groupId: number): void {
    const countryId = this.groupStates()[groupId]?.countryId;
    const group = this.checkoutGroups().find(g => g.clientId === groupId);
    if (!countryId || !group) {
      return;
    }

    if (!this.deliveryTypesSettled) {
      // Priced once the delivery types are in (onDeliveryTypesSettled).
      this.patchGroupState(groupId, { loading: true });
      return;
    }

    const weight = this.weightOf(group.items);
    this.patchGroupState(groupId, { loading: true });
    // Only the latest request of a group counts: a late older response must not overwrite a newer cost.
    this.deliveryCostRequests.get(groupId)?.unsubscribe();
    this.deliveryCostRequests.set(groupId, this.deliveryCostService.calculateDeliveryCost(countryId, weight, this.selectedDeliveryTypeId() ?? undefined).subscribe({
      next: (result) => {
        // Do not display the fallback €0: flag the failure so the summary
        // shows "unavailable" and order placement is blocked.
        this.patchGroupState(groupId, result.error
          ? { error: true, shippingCost: 0, loading: false }
          : { error: false, shippingCost: result.totalShippingCost, loading: false });
      },
      error: (err) => {
        this.logger.error('Failed to calculate delivery cost:', err);
        this.patchGroupState(groupId, { error: true, shippingCost: 0, loading: false });
      }
    }));
  }

  ngOnDestroy(): void {
    this.deliveryCostRequests.forEach(request => request.unsubscribe());
  }

  /** Discount badge text; only meaningful for a reduction (callers hide it otherwise). */
  formatDiscount(discount: number): string {
    return `-${Math.abs(discount)}%`;
  }

  onPlaceOrder(): void {
    if (this.isPlacingOrder() || this.cartItems().length === 0) {
      return;
    }

    // Guard against placing an order with missing required selections or an
    // uncalculated shipping cost, even if the button somehow gets triggered.
    if (!this.isCheckoutValid()) {
      const message = this.checkoutBlockedReason()
        ?? 'Please select a shipping address, payment type and delivery type before placing the order.';
      this.notification.error(message);
      this.orderError.set(message);
      return;
    }

    this.isPlacingOrder.set(true);
    this.orderError.set(null);

    // Today's prices once more right before placing: a change is shown, not placed.
    this.cartRefresh.refresh().subscribe(result => {
      if (this.cartRefresh.hasChanges(result)) {
        this.isPlacingOrder.set(false);
        void this.showCartChanges(result);
        return;
      }
      this.placeOrder();
    });
  }

  /**
   * One order per group (agents: per customer; everyone else: one), created atomically
   * by the checkout endpoint with the cart's key and the totals shown.
   */
  private placeOrder(): void {
    const payload = this.buildCheckoutPayload(false);
    const sentGroups = this.groupViews().map(({ group }) => group.clientId);

    this.orderService.checkout(payload).subscribe({
      next: response => this.onOrderPlaced(response),
      error: error => this.onPlaceOrderFailed(error, sentGroups)
    });
  }

  private onOrderPlaced({ orders, checkoutReference }: CheckoutResponse): void {
    this.cartService.clearCart();
    // The new order counts against the 14-day order limits now.
    this.cartService.refreshOrderLimits();
    this.isPlacingOrder.set(false);
    // The new order is an open payment now: update the budget strip.
    this.budgetService.refresh();
    const queryParams: Params = this.isAgent
      ? {
        orderNumbers: orders.map(o => o.orderNumber || o.id).join(','),
        orderIds: orders.map(o => o.id).join(','),
        checkoutReference
      }
      : { orderNumber: orders[0]?.orderNumber || orders[0]?.id, orderId: orders[0]?.id };
    this.router.navigate(['/customer/shop/order-success'], { queryParams });
  }

  /**
   * 409 with `groups`: an order costs something else now. Its delivery charge is taken
   * from the API (that is what it will be placed with), the products are reloaded and
   * the changes shown; the customer places again. 422 with `unavailableProducts`: those
   * lines are offered for removal. Anything else: the API's reason.
   *
   * @param sentGroups the group (client) id of each group in the request, by index
   */
  private onPlaceOrderFailed(error: unknown, sentGroups: number[]): void {
    const body = error instanceof HttpErrorResponse ? error.error : null;

    const changed = body?.groups as CheckoutChangedGroup[] | undefined;
    if ((error as HttpErrorResponse)?.status === 409 && Array.isArray(changed)) {
      for (const group of changed) {
        const groupId = sentGroups[group.index];
        if (groupId !== undefined && typeof group.deliveryCost === 'number') {
          this.deliveryCostRequests.get(groupId)?.unsubscribe();
          this.patchGroupState(groupId, { shippingCost: group.deliveryCost, error: false, loading: false });
        }
      }
      this.orderError.set(CART_CHANGED_MESSAGE);
      this.cartRefresh.refresh().subscribe(result => {
        this.isPlacingOrder.set(false);
        void this.showCartChanges(result, CART_CHANGED_MESSAGE, true);
      });
      return;
    }

    const unavailable = body?.unavailableProducts as UnavailableProduct[] | undefined;
    if ((error as HttpErrorResponse)?.status === 422 && Array.isArray(unavailable) && unavailable.length > 0) {
      this.isPlacingOrder.set(false);
      void this.cartRefresh.reviewUnavailable(unavailable.map(product => product.productId)).then(removed => {
        if (removed) {
          this.recalculateAllDeliveryCosts();
        }
      });
      return;
    }

    this.handleOrderError(error, 'Failed to place order. Please try again.');
  }

  /** Surfaces the backend's reason (e.g. purchase limit exceeded) when present. */
  private handleOrderError(error: unknown, fallback: string): void {
    this.logger.error(fallback, error);
    const err = error as { error?: { detail?: string; message?: string } } | null;
    const detail = err?.error?.detail || err?.error?.message;
    const message = detail || fallback;
    this.orderError.set(message);
    this.notification.error(message);
    this.isPlacingOrder.set(false);
  }

  /** A regular customer's draft for POST /api/v1/orders (orders go through the checkout endpoint). */
  private buildOrderData(isDraft: boolean): Record<string, unknown> {
    return {
      customerReference: this.internalReference().trim() || null,
      items: this.cartItems().map(item => this.toOrderItem(item)),
      isDraft,
      billingAddress: this.billingAddress(),
      shippingAddress: this.shippingAddress(),
      shippingAddressId: this.selectedShippingAddressId(),
      paymentType: this.paymentTypeIri(),
      deliveryType: this.deliveryTypeIri(),
      onBehalfOfClient: this.orderLevelOnBehalfOfIri()
    };
  }

  /**
   * Payload for POST /api/v1/orders/checkout: one group per managed client (agents;
   * own-company lines under onBehalfOfClient: null) or the whole cart (everyone else),
   * each with the shipping/billing address picked for it. An order also carries the
   * cart's key (one order per cart) and, per group, the total shown (net lines +
   * delivery), which the API holds the order to.
   */
  private buildCheckoutPayload(isDraft: boolean): CheckoutPayload {
    return {
      isDraft,
      customerReference: this.internalReference().trim() || null,
      notes: null,
      paymentType: this.paymentTypeIri(),
      deliveryType: this.deliveryTypeIri(),
      ...(isDraft ? {} : { cartKey: this.cartService.cartKey() }),
      groups: this.groupViews().map(({ group, state }) => ({
        onBehalfOfClient: group.clientId === OWN_COMPANY_GROUP ? null : `/api/v1/clients/${group.clientId}`,
        shippingAddressId: state.selectedShippingAddressId,
        billingAddressId: state.billingAddressId,
        items: group.items.map(item => ({
          product: `/api/v1/products/${item.product.id}`,
          quantity: item.quantity
        })),
        ...(isDraft ? {} : { expectedTotal: this.groupTotal(group.items, state) })
      }))
    };
  }

  private paymentTypeIri(): string | null {
    const id = this.selectedPaymentTypeId();
    return id ? `/api/v1/payment_types/${id}` : null;
  }

  private deliveryTypeIri(): string | null {
    const id = this.selectedDeliveryTypeId();
    return id ? `/api/v1/delivery_types/${id}` : null;
  }

  /**
   * Order-level on-behalf-of IRI, set only when the entire cart is for a single
   * managed client. Mixed-client carts carry the client per line instead (and the
   * order-level stays null). The backend re-validates and strips for non-agents.
   */
  private orderLevelOnBehalfOfIri(): string | null {
    const ids = new Set(
      this.cartItems().map(i => i.clientId).filter((id): id is number => id != null)
    );
    return ids.size === 1 ? `/api/v1/clients/${[...ids][0]}` : null;
  }

  /** Maps a cart line to its API item payload, stamping per-line on-behalf-of. */
  private toOrderItem(item: CheckoutItem): Record<string, unknown> {
    return {
      product: `/api/v1/products/${item.product.id}`,
      quantity: item.quantity,
      ...(item.clientId ? { onBehalfOfClient: `/api/v1/clients/${item.clientId}` } : {})
    };
  }

  onSaveDraft(): void {
    if (this.isPlacingOrder() || this.cartItems().length === 0) {
      return;
    }

    this.isPlacingOrder.set(true);
    this.orderError.set(null);

    const onSuccess = () => {
      this.cartService.clearCart();
      this.isPlacingOrder.set(false);
      this.router.navigate(['/customer/shop/products']);
    };
    const onError = (error: unknown) => this.handleOrderError(error, 'Failed to save draft. Please try again.');

    // Drafts don't require addresses; whatever is selected per group is sent along.
    if (this.isAgent) {
      this.orderService.checkout(this.buildCheckoutPayload(true)).subscribe({ next: onSuccess, error: onError });
    } else {
      this.orderService.createOrder(this.buildOrderData(true)).subscribe({ next: onSuccess, error: onError });
    }
  }
}
