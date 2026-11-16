import { Component, ChangeDetectionStrategy, inject, ChangeDetectorRef, AfterViewInit, ViewChild, TemplateRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { WishlistService } from '@core/services/wishlist.service';
import { CartService } from '@core/services/cart.service';
import { WishlistItem } from '@core/models/wishlist.model';
import { DataTableComponent, TableColumn } from '@app/ui-kit/organisms/data-table/data-table.component';
import { BreadcrumbsComponent, BreadcrumbItem } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { formatEuro } from '@utils/format-utils';

@Component({
  selector: 'app-wishlist-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    DataTableComponent,
    BreadcrumbsComponent,
    IconComponent
  ],
  templateUrl: './wishlist-page.component.html',
  styleUrls: ['./wishlist-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WishlistPageComponent implements AfterViewInit {
  @ViewChild('itemTemplate') itemTemplate!: TemplateRef<any>;
  @ViewChild('priceTemplate') priceTemplate!: TemplateRef<any>;
  @ViewChild('actionsTemplate') actionsTemplate!: TemplateRef<any>;

  private wishlistService = inject(WishlistService);
  private cartService = inject(CartService);
  private cdr = inject(ChangeDetectorRef);

  wishlistItems = this.wishlistService.wishlistItems;
  columns: TableColumn[] = [];

  breadcrumbItems: BreadcrumbItem[] = [
    { label: 'Shop', route: '/customer/shop' },
    { label: 'Wishlist' }
  ];

  ngAfterViewInit(): void {
    this.columns = [
      { key: 'item', label: 'Item', sortable: false, template: this.itemTemplate },
      { key: 'price', label: 'Price', sortable: false, width: '120px', template: this.priceTemplate },
      { key: 'actions', label: '', sortable: false, width: '48px', template: this.actionsTemplate }
    ];
    this.cdr.detectChanges();
  }

  get itemCount(): number {
    return this.wishlistItems().length;
  }

  readonly formatPrice = formatEuro;

  removeItem(item: WishlistItem): void {
    this.wishlistService.removeItem(item.id);
  }

  onAddToCart(): void {
    // Nothing moved: the cart has said why, and the entries are still here.
    if (this.wishlistService.moveToCart(this.cartService) === 0) {
      return;
    }
    this.cartService.openCart();
  }
}
