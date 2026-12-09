import { Component, ChangeDetectionStrategy, signal, computed, inject, OnInit, DestroyRef } from '@angular/core';

import { Router, RouterModule, ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';
import { BreadcrumbsComponent, BreadcrumbItem } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { ToastComponent } from '@app/ui-kit/molecules/toast/toast.component';
import { QuantitySelectorComponent } from '@app/ui-kit/molecules/quantity-selector/quantity-selector.component';
import { CarouselComponent, CarouselSlide } from '@app/ui-kit/molecules/carousel/carousel.component';
import { FavoriteButtonComponent } from '@app/ui-kit/atoms/favorite-button/favorite-button.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { ProductService } from '@core/services/http/product.service';
import { ProductLinkService } from '@core/services/http/product-link.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { ShopProduct } from '@core/models/shop-product.model';
import { LinkedProducts, Product } from '@core/models';
import { environment } from '@env/environment';
import { LoggerService } from '@services/logger.service';
import { formatEuro } from '@utils/format-utils';
import { wishlistEntryFor } from '@core/models/wishlist.model';
import { ErrorStateComponent } from '@app/ui-kit/molecules/error-state/error-state.component';
import { PackPriceComponent } from '../pack-price/pack-price.component';

interface ProductDetail extends ShopProduct {
  technicalDescription?: string;
}

/** One "Alternative parts" / "Replacement parts" block on the page. */
interface LinkedSection {
  title: string;
  products: ShopProduct[];
}

@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [
    ErrorStateComponent,
    RouterModule,
    BreadcrumbsComponent,
    ToastComponent,
    QuantitySelectorComponent,
    CarouselComponent,
    FavoriteButtonComponent,
    IconComponent,
    PackPriceComponent
],
  templateUrl: './product-detail.component.html',
  styleUrls: ['./product-detail.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProductDetailComponent implements OnInit {
  private readonly logger = inject(LoggerService).createLogger('ProductDetailComponent');

  private cartService = inject(CartService);
  private wishlistService = inject(WishlistService);
  private productService = inject(ProductService);
  private productLinkService = inject(ProductLinkService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private agentSelection = inject(AgentClientSelectionService);

  product = signal<ProductDetail | null>(null);
  quantity = signal(1);
  showToast = signal(false);
  isLoading = signal(true);
  
  // Image carousel slides
  productImages = signal<CarouselSlide[]>([]);
  
  // Linked parts (product_product_links where this product is the parent), in link `ord` order
  alternativeProducts = signal<ShopProduct[]>([]);
  replacementProducts = signal<ShopProduct[]>([]);

  /** Only non-empty sections render, so nothing shows when a product has no links. */
  linkedSections = computed<LinkedSection[]>(() => [
    { title: 'Alternative parts', products: this.alternativeProducts() },
    { title: 'Replacement parts', products: this.replacementProducts() }
  ].filter(section => section.products.length > 0));

  breadcrumbItems = computed<BreadcrumbItem[]>(() => {
    const prod = this.product();
    return [
      { label: 'Shop', route: '/customer/shop' },
      { label: prod?.name || 'Product' }
    ];
  });

  ngOnInit(): void {
    // Subscribe to route params to handle navigation between products
    this.route.paramMap.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(params => {
      const productId = params.get('id');
      if (productId) {
        this.loadProduct(productId);
      }
    });

    // Client agents: a different "ordering for" client means different prices. Reload the
    // product and its linked parts; the ForClientInterceptor tags the requests.
    this.agentSelection.selectedClientChanges$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const productId = this.route.snapshot.paramMap.get('id');
        if (productId) {
          this.loadProduct(productId);
        }
      });
  }

  /** Why no product is shown: it does not exist (or is not visible to this user), or loading failed. */
  loadError = signal<'not-found' | 'failed' | null>(null);

  retry(): void {
    const productId = this.route.snapshot.paramMap.get('id');
    if (productId) {
      this.loadProduct(productId);
    }
  }

  private loadProduct(productId: string): void {
    this.isLoading.set(true);
    this.loadError.set(null);

    // Load the product and its linked alternative/replacement parts
    forkJoin({
      productResponse: this.productService.getProductById(productId),
      linked: this.loadLinkedProducts(Number(productId))
    }).subscribe({
      next: ({ productResponse, linked }) => {
        // Check if product was found
        if (!productResponse) {
          this.logger.warn('Product not found:', productId);
          this.loadError.set('not-found');
          this.isLoading.set(false);
          return;
        }
        
        // Map to ProductDetail
        const detail = this.mapProductToDetail(productResponse);
        // Start at one order step (products with a step can't be bought in smaller amounts)
        // when a new product opens; a re-price reload of the same product keeps the quantity.
        if (this.product()?.id !== detail.id) {
          this.quantity.set(detail.qtyStep || 1);
        }
        this.product.set(detail);
        
        // Create image slides from real gallery or fallback
        if (productResponse.imageGallery && productResponse.imageGallery.length > 0) {
          this.productImages.set(productResponse.imageGallery.map((img, i) => ({
            id: img.id,
            imageUrl: `${environment.apiBaseUrl}${img.filePath}`,
            alt: `${productResponse.name} - ${i + 1}`
          })));
        } else {
          const imageUrl = this.getProductImageUrl(productResponse);
          this.productImages.set([{ id: 1, imageUrl, alt: productResponse.name }]);
        }
        
        this.alternativeProducts.set(linked.alternative);
        this.replacementProducts.set(linked.replacement);

        this.isLoading.set(false);
      },
      error: (error) => {
        this.logger.error('Failed to load product:', error);
        this.loadError.set(error?.status === 404 ? 'not-found' : 'failed');
        this.isLoading.set(false);
      }
    });
  }

  /**
   * Alternative/replacement parts (`product_product_links`, loaded by ProductLinkService in
   * link `ord` order; a failure degrades to empty lists there) mapped to shop products.
   */
  private loadLinkedProducts(productId: number): Observable<LinkedProducts<ShopProduct>> {
    return this.productLinkService.getLinkedProducts(productId).pipe(
      map(linked => ({
        alternative: linked.alternative.map(product => this.mapProductToShopProduct(product)),
        replacement: linked.replacement.map(product => this.mapProductToShopProduct(product))
      }))
    );
  }

  private mapProductToDetail(product: Product): ProductDetail {
    return {
      id: product.id,
      code: product.partNo,
      name: product.name,
      price: product.price,
      image: this.getProductImageUrl(product),
      isFavorite: false,
      group: 'general',
      technicalDescription: product.technicalDescription,
      shortDescription: product.shortDescription,
      weight: product.weight || undefined,
      qtyStep: product.qtyStep ?? null,
      quoteItemLimit: product.quoteItemLimit ?? null,
      inStock: product.inStock ?? true,
      hasDiscount: product.hasDiscount ?? false,
      discountPercent: product.campaignDiscountPercent ?? 0,
      discountedPrice: product.discountedPrice ?? product.price,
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

  private mapProductToShopProduct(product: Product): ShopProduct {
    return {
      id: product.id,
      code: product.partNo,
      name: product.name,
      price: product.price,
      image: this.getProductImageUrl(product),
      isFavorite: false,
      group: 'general',
      weight: product.weight || undefined,
      qtyStep: product.qtyStep ?? null,
      quoteItemLimit: product.quoteItemLimit ?? null,
      inStock: product.inStock ?? true,
      hasDiscount: product.hasDiscount ?? false,
      discountPercent: product.campaignDiscountPercent ?? 0,
      discountedPrice: product.discountedPrice ?? product.price,
      customerPrice: product.discountSource === 'customer_price',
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

  goBack(): void {
    this.router.navigate(['/customer/shop/products']);
  }

  onQuantityChange(value: number): void {
    this.quantity.set(value);
  }

  /** Most that can be added now (order limit minus the company's last 14 days); at least 1, the cart explains a refusal. */
  maxQuantity(product: ShopProduct | null | undefined): number {
    return product ? Math.max(1, this.cartService.maxQuantity(product)) : 999999;
  }

  incrementQuantity(): void {
    this.quantity.update(q => q + 1);
  }

  decrementQuantity(): void {
    this.quantity.update(q => Math.max(1, q - 1));
  }

  addToCart(): void {
    const product = this.product();
    // addItem returns false when an agent hasn't selected a client (shows its
    // own notification); only show the success toast when actually added.
    if (product && this.cartService.addItem(product, this.quantity())) {
      this.showToast.set(true);
    }
  }

  addToWishlist(): void {
    const product = this.product();
    if (product) {
      this.wishlistService.addItem(wishlistEntryFor(product));
    }
  }

  toggleFavorite(product: ShopProduct, event: Event): void {
    event.stopPropagation();
    this.onFavoriteToggle(product);
  }

  onFavoriteToggle(product: ShopProduct): void {
    const wasInWishlist = product.isFavorite;
    // A part may be linked as both alternative and replacement: keep both cards in sync
    const toggle = (list: ShopProduct[]) => list.map(p =>
      p.id === product.id ? { ...p, isFavorite: !p.isFavorite } : p
    );
    this.alternativeProducts.update(toggle);
    this.replacementProducts.update(toggle);

    if (!wasInWishlist) {
      this.wishlistService.addItem(wishlistEntryFor(product));
    } else {
      const wishlistItem = this.wishlistService.wishlistItems().find(i => i.productCode === product.code);
      if (wishlistItem) {
        this.wishlistService.removeItem(wishlistItem.id);
      }
    }
  }

  onRelatedProductClick(product: ShopProduct): void {
    this.router.navigate(['/customer/shop/products', product.id]);
    // Route subscription will handle loading the new product
  }

  readonly formatPrice = formatEuro;

  onToastClosed(): void {
    this.showToast.set(false);
  }

  onViewCart(): void {
    this.showToast.set(false);
    this.cartService.openCart();
  }
}
