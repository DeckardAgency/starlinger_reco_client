import { Component, ChangeDetectionStrategy, signal, computed, Output, EventEmitter, inject, OnInit, OnDestroy, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { Observable, Subscription } from 'rxjs';
import { CartService, CartItem } from '@core/services/cart.service';
import { CartRefreshService } from '@core/services/cart-refresh.service';
import { WishlistService } from '@core/services/wishlist.service';
import { OrderService } from '@core/services/http/order.service';
import { AddressService } from '@core/services/http/address.service';
import { DeliveryCostService } from '@core/services/http/delivery-cost.service';
import { AuthService } from '@core/auth/auth.service';
import { VatLabelService } from '@core/services/vat-label.service';
import { USER_ROLES } from '@core/models/auth.model';
import { CheckoutPayload } from '@core/models/order.model';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { ToastComponent } from '@app/ui-kit/molecules/toast/toast.component';
import { QuantitySelectorComponent } from '@app/ui-kit/molecules/quantity-selector/quantity-selector.component';
import { FavoriteButtonComponent } from '@app/ui-kit/atoms/favorite-button/favorite-button.component';
import { LoggerService } from '@services/logger.service';
import { formatEuro } from '@utils/format-utils';
import { lineAmount, roundCents, sumCents } from '@utils/money-utils';
import { unitPriceOf } from '@core/models/shop-product.mapper';
import { wishlistEntryFor } from '@core/models/wishlist.model';

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    QuantitySelectorComponent,
    FavoriteButtonComponent,
    ToastComponent
  ],
  templateUrl: './cart.component.html',
  styleUrls: ['./cart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CartComponent implements OnInit, OnDestroy {
  private readonly logger = inject(LoggerService).createLogger('CartComponent');

  @Output() close = new EventEmitter<void>();

  private cartService = inject(CartService);
  private cartRefresh = inject(CartRefreshService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private wishlistService = inject(WishlistService);
  private orderService = inject(OrderService);
  private addressService = inject(AddressService);
  private deliveryCostService = inject(DeliveryCostService);
  private authService = inject(AuthService);
  private vatLabel = inject(VatLabelService);
  private router = inject(Router);

  isOpen = signal(true);
  isSavingDraft = signal(false);
  billingAddress = signal('');
  shippingAddress = signal('');
  shippingCountryId = signal<number | null>(null);
  showToast = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error'>('success');

  ngOnInit(): void {
    document.body.style.overflow = 'hidden';
    this.loadClientAddresses();
    // The cart holds the prices of the moment each product was added: take today's.
    if (this.isBrowser) {
      this.cartRefresh.refresh().subscribe(async result => {
        if (result?.weightChanged) {
          this.recalculateDeliveryCost();
        }
        if (await this.cartRefresh.review(result)) {
          this.recalculateDeliveryCost();
        }
      });
    }
  }

  private loadClientAddresses(): void {
    const user = this.authService.getCurrentUser();
    const clientId = user?.client?.id;
    if (!clientId) {
      this.isLoadingShipping.set(false);
      return;
    }

    this.addressService.getAddressesByClient(clientId).subscribe({
      next: (addresses) => {
        const billing = addresses.find(a => a.isBilling && a.isActive);
        if (billing) {
          this.billingAddress.set(this.addressService.formatAddress(billing));
        }
        const shipping = addresses.find(a => a.isDelivery && a.isActive);
        if (shipping) {
          this.shippingAddress.set(this.addressService.formatAddress(shipping));
          if (shipping.country?.id) {
            this.shippingCountryId.set(shipping.country.id);
            this.calculateDeliveryCost(shipping.country.id);
          } else {
            // No country, no price: showing 0,00 would read as free shipping.
            this.shippingError.set(true);
            this.isLoadingShipping.set(false);
          }
        } else {
          this.isLoadingShipping.set(false);
        }
      },
      error: (err) => {
        // Without this the shipping spinner would stick forever on failure.
        this.logger.error('Failed to load addresses:', err);
        this.isLoadingShipping.set(false);
        this.toastType.set('error');
        this.toastMessage.set('Could not load your addresses. Please try again.');
        this.showToast.set(true);
      }
    });
  }

  private calculateDeliveryCost(countryId: number): void {
    const weight = this.totalWeight();
    // Only the latest request counts: an older response must not overwrite a newer cost.
    this.deliveryCostRequest?.unsubscribe();
    this.deliveryCostRequest = this.deliveryCostService.calculateDeliveryCost(countryId, weight).subscribe(result => {
      this.shippingError.set(result.error === true);
      this.shippingCost.set(result.error ? 0 : result.totalShippingCost);
      this.isLoadingShipping.set(false);
    });
  }

  private recalculateDeliveryCost(): void {
    const countryId = this.shippingCountryId();
    if (countryId) {
      this.calculateDeliveryCost(countryId);
    }
  }

  ngOnDestroy(): void {
    document.body.style.overflow = '';
    this.deliveryCostRequest?.unsubscribe();
  }

  private deliveryCostRequest?: Subscription;
  internalReference = signal('');
  shippingCost = signal(0);
  /** True when the delivery cost could not be determined (failed request or address without a country). */
  shippingError = signal(false);
  isLoadingShipping = signal(true);

  cartItems = this.cartService.cartItems;

  /** Client agents see the cart grouped into a collapsible section per managed client. */
  get isAgent(): boolean {
    return this.authService.hasRole(USER_ROLES.CLIENT_AGENT);
  }

  /**
   * Per-client grouping of the cart for the agent view. Lines are already
   * de-duplicated per (product, client) by the cart service, so each client's
   * items are distinct. Lines with no client fall into a "My Company" group.
   */
  groupedByClient = computed(() => {
    const groups = new Map<number, { clientId: number; clientName: string; clientCode: string; items: CartItem[] }>();
    for (const item of this.cartItems()) {
      const key = item.clientId ?? -1;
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

  private collapsedGroups = signal<Set<number>>(new Set());

  isExpanded(clientId: number): boolean {
    return !this.collapsedGroups().has(clientId);
  }

  toggleGroup(clientId: number): void {
    this.collapsedGroups.update(prev => {
      const next = new Set(prev);
      next.has(clientId) ? next.delete(clientId) : next.add(clientId);
      return next;
    });
  }

  itemCount = computed(() => this.cartItems().reduce((sum, item) => sum + item.quantity, 0));

  totalWeight = computed(() =>
    this.cartItems().reduce((sum, item) => {
      const weight = this.deliveryCostService.parseWeight(item.product.weight);
      return sum + (weight * item.quantity);
    }, 0)
  );

  /** Net lines, each unit price x quantity rounded to cents as the API charges it. */
  subtotal = computed(() =>
    sumCents(this.cartItems().map(item => this.lineTotal(item)))
  );

  /** "Total value without 20 % VAT", or "Total value" when no company ordered for pays VAT. */
  totalLabel = computed(() => this.vatLabel.totalLabel(this.cartItems()));

  total = computed(() => {
    const sub = this.subtotal();
    return sub > 0 ? roundCents(sub + this.shippingCost()) : 0;
  });

  unitPrice(item: CartItem): number {
    return unitPriceOf(item.product, item.discountPercent);
  }

  lineTotal(item: CartItem): number {
    return lineAmount(this.unitPrice(item), item.quantity);
  }

  /** The line at the list price, shown struck through next to a discounted line. */
  listTotal(item: CartItem): number {
    return lineAmount(item.product.price, item.quantity);
  }

  /** Most this line may hold now (order limit minus the company's last 14 days); never below what it holds. */
  maxQuantity(item: CartItem): number {
    return Math.max(this.cartService.maxQuantity(item.product, item.clientId), item.quantity);
  }

  onQuantityChange(item: CartItem, quantity: number): void {
    this.cartService.updateQuantity(item.id, quantity);
    this.recalculateDeliveryCost();
  }

  onQuantityAdjusted(event: { original: number; adjusted: number; step: number }): void {
    this.toastType.set('success');
    this.toastMessage.set(`Quantity adjusted to ${event.adjusted} to match the minimum step of ${event.step}.`);
    this.showToast.set(true);
  }

  incrementQuantity(item: CartItem): void {
    this.cartService.updateQuantity(item.id, item.quantity + 1);
    this.recalculateDeliveryCost();
  }

  decrementQuantity(item: CartItem): void {
    this.cartService.updateQuantity(item.id, Math.max(1, item.quantity - 1));
    this.recalculateDeliveryCost();
  }

  removeItem(item: CartItem): void {
    this.cartService.removeItem(item.id);
    this.recalculateDeliveryCost();
  }

  toggleFavorite(item: CartItem): void {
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

  onBackToProducts(): void {
    this.closeCart();
    this.router.navigate(['/customer/shop/products']);
  }

  onSaveDraft(): void {
    if (this.isSavingDraft() || this.cartItems().length === 0) {
      return;
    }

    this.isSavingDraft.set(true);

    const customerReference = this.internalReference().trim() || null;
    const productIri = (item: CartItem) => `/api/v1/products/${item.product.id}`;

    // Agents save one draft per customer through the batch endpoint, like the
    // checkout page: a plain order would lose who each line is ordered for.
    const request: Observable<unknown> = this.isAgent
      ? this.orderService.checkout(this.buildAgentDraftPayload(customerReference, productIri))
      : this.orderService.createOrder({
        customerReference,
        items: this.cartItems().map(item => ({ product: productIri(item), quantity: item.quantity })),
        isDraft: true,
        billingAddress: this.billingAddress(),
        shippingAddress: this.shippingAddress()
      });

    request.subscribe({
      next: () => {
        this.cartService.clearCart();
        this.isSavingDraft.set(false);
        this.toastType.set('success');
        this.toastMessage.set('Draft saved successfully.');
        this.showToast.set(true);
        setTimeout(() => this.closeCart(), 1500);
      },
      error: (error) => {
        this.logger.error('Failed to save draft:', error);
        this.isSavingDraft.set(false);
        this.toastType.set('error');
        // The API explains a rejected agent draft (for example a line without a customer).
        this.toastMessage.set(error?.error?.detail || 'Failed to save draft. Please try again.');
        this.showToast.set(true);
      }
    });
  }

  /**
   * One group per customer. Addresses are chosen on the checkout page; a draft
   * does not need them.
   */
  private buildAgentDraftPayload(customerReference: string | null, productIri: (item: CartItem) => string): CheckoutPayload {
    return {
      isDraft: true,
      customerReference,
      notes: null,
      paymentType: null,
      deliveryType: null,
      groups: this.groupedByClient().map(group => ({
        onBehalfOfClient: group.clientId === -1 ? null : `/api/v1/clients/${group.clientId}`,
        shippingAddressId: null,
        billingAddressId: null,
        items: group.items.map(item => ({ product: productIri(item), quantity: item.quantity }))
      }))
    };
  }

  onToastClosed(): void {
    this.showToast.set(false);
  }

  onCheckout(): void {
    this.closeCart();
    this.router.navigate(['/customer/shop/checkout']);
  }

  closeCart(): void {
    this.isOpen.set(false);
    setTimeout(() => {
      this.close.emit();
      this.cartService.closeCart();
    }, 300);
  }

  onScrimClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('cart-overlay')) {
      this.closeCart();
    }
  }
}
