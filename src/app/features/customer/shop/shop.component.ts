import { Component, ChangeDetectionStrategy, signal, computed, inject, OnInit, OnDestroy, AfterViewInit, ViewChild, ElementRef, PLATFORM_ID, DestroyRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Subject, of } from 'rxjs';
import { debounceTime, filter, switchMap, map, catchError, tap } from 'rxjs/operators';
import { BreadcrumbsComponent, BreadcrumbItem } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { ToastComponent } from '@app/ui-kit/molecules/toast/toast.component';
import { QuantitySelectorComponent } from '@app/ui-kit/molecules/quantity-selector/quantity-selector.component';
import { CarouselComponent, CarouselSlide } from '@app/ui-kit/molecules/carousel/carousel.component';
import { EmptyStateComponent } from '@app/ui-kit/molecules/empty-state/empty-state.component';
import { FavoriteButtonComponent } from '@app/ui-kit/atoms/favorite-button/favorite-button.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { ProductService, ProductSort } from '@core/services/http/product.service';
import { ProductGroupService } from '@core/services/http/product-group.service';
import { ProductLinkService } from '@core/services/http/product-link.service';
import { AuthService } from '@core/auth/auth.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { USER_ROLES } from '@core/models/auth.model';
import { AgentClientSelectComponent } from './agent-client-select/agent-client-select.component';
import { PackPriceComponent } from './pack-price/pack-price.component';
import { ShopProduct } from '@core/models/shop-product.model';
import { LinkedProducts, Product, ProductGroup, ProductsCollection } from '@core/models';
import { environment } from '@env/environment';
import { LoggerService } from '@services/logger.service';
import { formatEuro } from '@utils/format-utils';
import { wishlistEntryFor } from '@core/models/wishlist.model';
import { ErrorStateComponent } from '@app/ui-kit/molecules/error-state/error-state.component';
import { NotificationService } from '@core/services/notification.service';

// Filter group interface for UI
interface FilterGroup {
  id: string;
  label: string;
  code: string;
}

/** One "Alternative parts" / "Replacement parts" sublist of the panel's connected parts. */
interface LinkedSection {
  title: string;
  products: ShopProduct[];
}

const NO_LINKED_PRODUCTS: LinkedProducts<ShopProduct> = { alternative: [], replacement: [] };

/** Shorter terms show the whole list (the old shop searched from two characters). */
export const MIN_SEARCH_LENGTH = 2;

/** The old shop's sort dropdown; "Latest first" is the API's default order. */
export const SORT_OPTIONS: { value: ProductSort; label: string }[] = [
  { value: 'latest', label: 'Latest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'price-asc', label: 'Price low to high' },
  { value: 'price-desc', label: 'Price high to low' }
];

@Component({
  selector: 'app-shop',
  standalone: true,
  imports: [
    ErrorStateComponent,
    FormsModule,
    RouterModule,
    BreadcrumbsComponent,
    ToastComponent,
    QuantitySelectorComponent,
    CarouselComponent,
    EmptyStateComponent,
    FavoriteButtonComponent,
    IconComponent,
    AgentClientSelectComponent,
    PackPriceComponent
],
  templateUrl: './shop.component.html',
  styleUrls: ['./shop.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShopComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly logger = inject(LoggerService).createLogger('ShopComponent');

  @ViewChild('scrollSentinel') scrollSentinel!: ElementRef<HTMLDivElement>;
  @ViewChild('productsContainer') productsContainer!: ElementRef<HTMLDivElement>;
  private observer: IntersectionObserver | null = null;
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private router: Router;
  private productService = inject(ProductService);
  private productGroupService = inject(ProductGroupService);

  // View mode: 'grid' or 'list'
  viewMode = signal<'grid' | 'list'>('list');

  // Search and filter: the field as typed, and the term the list is searched for
  searchInput = signal('');
  searchQuery = signal('');
  private searchSubject = new Subject<string>();
  // Single funnel for both search-reloads (page 1, replace) and infinite-scroll
  // load-more (append). switchMap cancels any in-flight request when a new one
  // arrives, so a fresh search can never be overwritten by a late page-N response
  // from a previous query.
  private productRequest = new Subject<{ page: number; append: boolean }>();
  selectedGroups = signal<string[]>([]);
  isFilterOpen = signal(false);
  readonly sortOptions = SORT_OPTIONS;
  sort = signal<ProductSort>('latest');

  // Infinite scroll
  currentPage = signal(1);
  totalItems = signal(0);
  readonly itemsPerPage = 30;
  isLoadingMore = signal(false);
  hasMore = computed(() => this.products().length < this.totalItems());

  // Loading state
  isLoading = signal(true);
  /** True when the list could not be loaded and there is nothing to show instead. */
  loadFailed = signal(false);
  private notification = inject(NotificationService);

  // Selected product for detail view
  selectedProduct = signal<ShopProduct | null>(null);
  quantity = signal(1);
  
  // Computed carousel slides for selected product
  selectedProductImages = computed<CarouselSlide[]>(() => {
    const product = this.selectedProduct();
    if (!product) return [];

    // Use real imageGallery if available
    if (product.imageGallery && product.imageGallery.length > 0) {
      return product.imageGallery.map((img, i) => ({
        id: img.id,
        imageUrl: `${environment.apiBaseUrl}${img.filePath}`,
        alt: `${product.name} - ${i + 1}`
      }));
    }

    // Fallback to featured image
    return [{ id: 1, imageUrl: product.image, alt: product.name }];
  });

  // Toast
  showToast = signal(false);

  // Cart & Wishlist
  private cartService = inject(CartService);
  private wishlistService = inject(WishlistService);
  private authService = inject(AuthService);
  private agentSelection = inject(AgentClientSelectionService);
  private destroyRef = inject(DestroyRef);

  /** Client agents see the "ordering for" bar + per-client cart badges. */
  get isAgent(): boolean {
    return this.authService.hasRole(USER_ROLES.CLIENT_AGENT);
  }

  /** Agent flow: the managed client the shown prices belong to (null = the agent's own company). */
  pricedForClient = toSignal(this.agentSelection.selectedClient$, { requireSync: true });

  /**
   * Connected parts of the open panel (`product_product_links`), mapped to shop products.
   * Re-fetched whenever the selection changes or an agent switches customer (prices).
   */
  private productLinkService = inject(ProductLinkService);
  private linkedRequest = new Subject<number>();
  linkedProducts = signal<LinkedProducts<ShopProduct>>(NO_LINKED_PRODUCTS);

  /** Only non-empty sections render, so the whole block hides when a product has no links. */
  linkedSections = computed<LinkedSection[]>(() => [
    { title: 'Alternative parts', products: this.linkedProducts().alternative },
    { title: 'Replacement parts', products: this.linkedProducts().replacement }
  ].filter(section => section.products.length > 0));

  /** Per-client summary of what's currently in the cart (agent flow). */
  cartClientBadges = computed(() => {
    type Badge = {
      clientId: number;
      clientName: string;
      itemCount: number;
      products: { code: string; name: string; quantity: number }[];
    };
    const groups = new Map<number, Badge>();
    for (const item of this.cartService.cartItems()) {
      if (item.clientId == null) continue;
      const g = groups.get(item.clientId)
        ?? { clientId: item.clientId, clientName: item.clientName ?? '', itemCount: 0, products: [] };
      g.itemCount += 1;
      g.products.push({ code: item.product.code, name: item.product.name, quantity: item.quantity });
      groups.set(item.clientId, g);
    }
    return Array.from(groups.values());
  });

  constructor(router: Router) {
    this.router = router;
  }

  // Products and groups loaded from API
  products = signal<ShopProduct[]>([]);
  productGroups = signal<FilterGroup[]>([]);

  ngOnInit(): void {
    if (this.isMobile()) {
      this.viewMode.set('list');
    }

    // Server-side search with debounce; below two characters the whole list shows.
    // Only a different term reloads (typing a space or a first letter does not).
    this.searchSubject.pipe(
      map(value => value.trim()),
      map(term => term.length >= MIN_SEARCH_LENGTH ? term : ''),
      debounceTime(300),
      filter(term => term !== this.searchQuery())
    ).subscribe(query => {
      this.searchQuery.set(query);
      this.reloadProducts();
    });

    // Client agents: a different "ordering for" client means different prices. Re-fetch
    // the list (and the open detail panel); the ForClientInterceptor tags the requests.
    this.agentSelection.selectedClientChanges$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.reloadProducts();
        const open = this.selectedProduct();
        if (open) {
          this.loadSelectedProductDetail(open.id);
        }
      });

    // Product requests (search reloads + load-more) share one switchMap'd stream.
    this.productRequest.pipe(
      // A reload cancels any in-flight load-more, so its flag is reset here as well;
      // otherwise a stuck isLoadingMore would block infinite scroll for good.
      tap(req => {
        this.isLoading.set(!req.append);
        this.isLoadingMore.set(req.append);
      }),
      switchMap(req => {
        const query = this.searchQuery() || undefined;
        const options = { sort: this.sort(), productGroupIds: this.selectedGroups() };
        return this.productService.getProducts(req.page, this.itemsPerPage, query, options).pipe(
          map(products => ({ req, products } as { req: { page: number; append: boolean }; products: ProductsCollection | null })),
          catchError(error => {
            this.logger.error('Failed to load products:', error);
            return of({ req, products: null } as { req: { page: number; append: boolean }; products: ProductsCollection | null });
          })
        );
      })
    ).subscribe(({ req, products }) => {
      if (products) {
        const shopProducts = products.member.map(product => this.mapProductToShopProduct(product));
        if (req.append) {
          this.products.update(current => [...current, ...shopProducts]);
        } else {
          this.products.set(shopProducts);
        }
        this.totalItems.set(products.totalItems);
        this.currentPage.set(req.page);
        this.loadFailed.set(false);
      } else if (!req.append) {
        // Nothing on screen: say so in place of the list. Otherwise the shown list
        // stays (a failed search) and a toast explains why it did not change.
        if (this.products().length === 0) {
          this.loadFailed.set(true);
        } else {
          this.notification.error('The products could not be loaded. Please try again.');
        }
      }
      if (req.append) {
        this.isLoadingMore.set(false);
      } else {
        this.isLoading.set(false);
      }
    });

    // The first list goes through the same stream as searches, so a search typed
    // before it arrives cancels it instead of being overwritten by it.
    this.reloadProducts();
    this.loadProductGroups();

    // Connected parts of the open panel: one switchMap'd stream, so a fast re-select (or a
    // customer switch) cancels the previous request; cleared up front so stale rows never show.
    this.linkedRequest.pipe(
      tap(() => this.linkedProducts.set(NO_LINKED_PRODUCTS)),
      switchMap(productId => this.productLinkService.getLinkedProducts(productId)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(linked => this.linkedProducts.set({
      alternative: linked.alternative.map(product => this.mapProductToShopProduct(product)),
      replacement: linked.replacement.map(product => this.mapProductToShopProduct(product))
    }));
  }

  ngAfterViewInit(): void {
    this.setupIntersectionObserver();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.searchSubject.complete();
    this.productRequest.complete();
    this.linkedRequest.complete();
  }

  private setupIntersectionObserver(): void {
    // IntersectionObserver does not exist on the server
    if (!this.isBrowser) {
      return;
    }
    const root = this.productsContainer?.nativeElement || null;
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && this.hasMore() && !this.isLoadingMore() && !this.isLoading()) {
          this.loadMore();
        }
      },
      { root, threshold: 0.1 }
    );
    if (this.scrollSentinel) {
      this.observer.observe(this.scrollSentinel.nativeElement);
    }
  }

  private loadProductGroups(): void {
    this.productGroupService.getProductGroups().subscribe({
      next: (groups) => this.productGroups.set(groups.member.map(group => this.mapProductGroupToFilterGroup(group))),
      error: (error) => this.logger.error('Failed to load product groups:', error)
    });
  }

  /** Retry of a failed list load. */
  retryProducts(): void {
    this.reloadProducts();
  }

  private reloadProducts(): void {
    // Page 1, replace the list. Routed through the switchMap'd stream so it
    // cancels any in-flight load-more from the previous query.
    this.productRequest.next({ page: 1, append: false });
  }

  private loadMore(): void {
    // Next page, append. A subsequent search will cancel this if it's still in
    // flight, preventing stale results from being appended to the new list.
    this.productRequest.next({ page: this.currentPage() + 1, append: true });
  }

  private mapProductToShopProduct(product: Product): ShopProduct {
    const hasDiscount = product.hasDiscount ?? false;
    const discountPercent = product.campaignDiscountPercent ?? 0;
    const discountedPrice = product.discountedPrice ?? product.price;

    return {
      id: product.id,
      code: product.partNo,
      name: product.name,
      price: product.price,
      image: this.getProductImageUrl(product),
      isFavorite: this.wishlistService.wishlistItems().some(i => i.productCode === product.partNo),
      group: String(product.productGroupId || ''),
      technicalDescription: product.technicalDescription,
      shortDescription: product.shortDescription,
      weight: product.weight || undefined,
      qtyStep: product.qtyStep ?? null,
      quoteItemLimit: product.quoteItemLimit ?? null,
      inStock: product.inStock ?? true,
      hasDiscount,
      discountPercent,
      discountedPrice,
      customerPrice: product.discountSource === 'customer_price',
      hasOwnPrice: product.hasCustomerPrice ?? false,
      imageGallery: (product.imageGallery || []).map(img => ({
        id: img.id,
        filePath: img.filePath,
        filename: img.filename,
        mimeType: img.mimeType
      })),
      documents: (product.documents as any[] || []).map((doc: any) => ({
        id: doc.id,
        filePath: doc.filePath,
        filename: doc.filename,
        mimeType: doc.mimeType
      }))
    };
  }

  private getProductImageUrl(product: Product): string {
    if (product.featuredImage?.filePath) {
      return `${environment.apiBaseUrl}${product.featuredImage.filePath}`;
    }
    return '/images/product-placeholder.svg';
  }

  getDocumentUrl(doc: { filePath: string }): string {
    return `${environment.apiBaseUrl}${doc.filePath}`;
  }

  getDocumentIcon(mimeType: string): string {
    if (mimeType?.includes('pdf')) return 'file-text';
    if (mimeType?.includes('spreadsheet') || mimeType?.includes('excel') || mimeType?.includes('csv')) return 'file-spreadsheet';
    return 'file';
  }

  private mapProductGroupToFilterGroup(group: ProductGroup): FilterGroup {
    return {
      id: String(group.id),
      label: group.name,
      code: group.productGroupCode
    };
  }

  // Breadcrumb
  breadcrumbItems: BreadcrumbItem[] = [
    { label: 'Shop' }
  ];

  totalCount = computed(() => this.totalItems());

  // Get selected group labels for display
  selectedGroupLabels = computed(() => {
    const groups = this.productGroups();
    return this.selectedGroups().map(groupId => {
      const group = groups.find(g => g.id === groupId);
      return { id: groupId, label: group?.label || groupId };
    });
  });

  setViewMode(mode: 'grid' | 'list'): void {
    this.viewMode.set(mode);
  }

  onSearchChange(value: string): void {
    this.searchInput.set(value);
    this.searchSubject.next(value);
  }

  /** A different sort reloads the list from page one. */
  onSortChange(value: string): void {
    const sort = SORT_OPTIONS.find(option => option.value === value)?.value;
    if (sort && sort !== this.sort()) {
      this.sort.set(sort);
      this.reloadProducts();
    }
  }

  toggleFilter(): void {
    this.isFilterOpen.set(!this.isFilterOpen());
  }

  /** The API filters by product group, so the count and the following pages stay right. */
  toggleGroup(groupId: string): void {
    const current = this.selectedGroups();
    if (current.includes(groupId)) {
      this.selectedGroups.set(current.filter(id => id !== groupId));
    } else {
      this.selectedGroups.set([...current, groupId]);
    }
    this.reloadProducts();
  }

  isGroupSelected(groupId: string): boolean {
    return this.selectedGroups().includes(groupId);
  }

  removeFilter(groupId: string): void {
    this.selectedGroups.set(this.selectedGroups().filter(id => id !== groupId));
    this.reloadProducts();
  }

  getFilterButtonLabel(): string {
    const count = this.selectedGroups().length;
    if (count === 0) return 'Filter by product group';
    return `${count} filter${count > 1 ? 's' : ''} selected`;
  }

  toggleFavorite(product: ShopProduct, event: Event): void {
    event.stopPropagation();
    this.onFavoriteToggle(product);
  }

  onFavoriteToggle(product: ShopProduct): void {
    const wasInWishlist = product.isFavorite;
    const updated = this.products().map(p =>
      p.id === product.id ? { ...p, isFavorite: !p.isFavorite } : p
    );
    this.products.set(updated);

    if (!wasInWishlist) {
      this.wishlistService.addItem(wishlistEntryFor(product));
    } else {
      const wishlistItem = this.wishlistService.wishlistItems().find(i => i.productCode === product.code);
      if (wishlistItem) {
        this.wishlistService.removeItem(wishlistItem.id);
      }
    }
  }

  readonly formatPrice = formatEuro;

  private isMobile(): boolean {
    // No window on the server; SSR renders the default (desktop) layout
    return this.isBrowser && window.innerWidth <= 576;
  }

  /** Tablet + mobile: navigate to full detail page instead of split panel */
  private isCompactView(): boolean {
    return this.isBrowser && window.innerWidth <= 1024;
  }

  onProductClick(product: ShopProduct): void {
    if (this.isCompactView()) {
      this.router.navigate(['/customer/shop/products', product.id]);
      return;
    }
    // In list view, show detail panel; in grid view, navigate to detail page
    if (this.viewMode() === 'list') {
      this.selectProduct(product);
    } else {
      this.router.navigate(['/customer/shop/products', product.id]);
    }
  }

  onArrowClick(product: ShopProduct, event: Event): void {
    event.stopPropagation();
    if (this.isCompactView()) {
      this.router.navigate(['/customer/shop/products', product.id]);
    } else {
      this.selectProduct(product);
    }
  }

  selectProduct(product: ShopProduct): void {
    // Open immediately with the list data (name, price, featured image).
    this.selectedProduct.set(product);
    // Start at one order step (products with a step can't be bought in smaller amounts)
    this.quantity.set(product.qtyStep || 1);
    this.loadSelectedProductDetail(product.id);
  }

  /**
   * imageGallery/documents are not part of the list payload (kept out so the shop
   * grid stays light). Fetch the full product on demand and enrich the open panel; the
   * carousel/documents render once it arrives. Also re-prices the panel when an agent
   * switches client.
   */
  private loadSelectedProductDetail(productId: number): void {
    this.linkedRequest.next(productId);
    this.productService.getProductById(String(productId)).subscribe({
      next: (full) => {
        // Only apply if this product is still the selected one (guards fast re-selects).
        if (this.selectedProduct()?.id === productId) {
          this.selectedProduct.set(this.mapProductToShopProduct(full));
        }
      },
      error: () => { /* keep list data; detail media just won't show */ }
    });
  }

  isProductSelected(product: ShopProduct): boolean {
    return this.selectedProduct()?.id === product.id;
  }

  onQuantityChange(value: number): void {
    this.quantity.set(value);
  }

  /** Most that can be added now (order limit minus the company's last 14 days); at least 1, the cart explains a refusal. */
  maxQuantity(product: ShopProduct | null | undefined): number {
    return product ? Math.max(1, this.cartService.maxQuantity(product)) : 999999;
  }

  addToCart(): void {
    const product = this.selectedProduct();
    // addItem returns false when an agent hasn't picked a client yet (it shows
    // its own notification); only surface the success toast when it was added.
    if (product && this.cartService.addItem(product, this.quantity())) {
      this.showToast.set(true);
    }
  }

  /** "Add" on a connected-parts row: one order step of that part, same toast as the main button. */
  addLinkedToCart(part: ShopProduct, event: Event): void {
    event.stopPropagation();
    if (this.cartService.addItem(part, part.qtyStep || 1)) {
      this.showToast.set(true);
    }
  }

  onToastClosed(): void {
    this.showToast.set(false);
  }

  onViewCart(): void {
    this.showToast.set(false);
    this.cartService.openCart();
  }

  addToWishlist(): void {
    const product = this.selectedProduct();
    if (product) {
      this.wishlistService.addItem(wishlistEntryFor(product));
      // Mark as favorite in the product list too
      const updated = this.products().map(p =>
        p.id === product.id ? { ...p, isFavorite: true } : p
      );
      this.products.set(updated);
    }
  }

  trackByProductId(index: number, product: ShopProduct): number {
    return product.id;
  }
}
