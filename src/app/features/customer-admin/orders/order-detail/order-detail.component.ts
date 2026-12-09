import { Component, ChangeDetectionStrategy, ChangeDetectorRef, signal, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { Observable, Subject, takeUntil } from 'rxjs';

import { BreadcrumbsComponent, BreadcrumbItem } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { BadgeComponent, BadgeVariant } from '@app/ui-kit/atoms/badge/badge.component';
import { ButtonComponent } from '@app/ui-kit/atoms/button/button.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { MobileFooterComponent } from '@app/ui-kit/molecules/mobile-footer/mobile-footer.component';
import { OrderService } from '@core/services/http/order.service';
import { OrderToCartService } from '@core/services/order-to-cart.service';
import { AlertService } from '@core/services/alert.service';
import { AuthService } from '@core/auth/auth.service';
import { Order, OrderDocument } from '@core/models/order.model';
import { LoggerService } from '@services/logger.service';
import { formatEuro } from '@utils/format-utils';
import { ErrorStateComponent } from '@app/ui-kit/molecules/error-state/error-state.component';

// Display interfaces
interface OrderDetailProduct {
  partNo: string;
  productName: string;
  weight: string;
  quantity: number;
  unitPrice: number;
  discount: string;
  price: number;
}

interface OrderDetailProductGroup {
  id: string;
  name: string;
  products: OrderDetailProduct[];
  isExpanded: boolean;
}

interface OrderDetailLogMessage {
  status: string;
  statusVariant: BadgeVariant;
  dateTime: string;
  user: string;
  message: string;
}

interface OrderDetailTrackingEvent {
  id: number;
  status: string;
  statusLabel: string;
  description: string | null;
  location: string | null;
  occurredAt: string;
}

interface OrderDetail {
  id: number;
  orderNumber?: string;
  type: 'order';
  internalRef: string;
  dateCreated: string;
  partsOrdered?: number;
  status: string;
  productGroups?: OrderDetailProductGroup[];
  /** Items + delivery, net: the old shop's order amount. */
  totalPrice?: number;
  /** Net delivery charge fixed when the order was placed; null when not known (yet). */
  deliveryCost?: number | null;
  amountPaid?: number;
  logMessages: OrderDetailLogMessage[];
  trackingNumber?: string | null;
  trackingCarrier?: string | null;
  trackingUrl?: string | null;
  dispatchedAt?: string | null;
  /** ISO date the order was marked paid (status `paid`), rendered with the date pipe. */
  paidAt?: string | null;
  trackingEvents?: OrderDetailTrackingEvent[];
  /** Agent orders: comma-joined managed-client names, null otherwise */
  onBehalfOf?: string | null;
  /** Agent batch checkout: reference shared by the orders placed together */
  checkoutReference?: string | null;
  /** Newest order confirmation from Starlinger's ERP, null while none has arrived. */
  orderConfirmation?: OrderDocument | null;
}

@Component({
  selector: 'app-order-detail',
  standalone: true,
  imports: [
    ErrorStateComponent,
    CommonModule,
    RouterModule,
    BreadcrumbsComponent,
    BadgeComponent,
    ButtonComponent,
    IconComponent,
    MobileFooterComponent
  ],
  templateUrl: './order-detail.component.html',
  styleUrls: ['./order-detail.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrderDetailComponent implements OnInit, OnDestroy {
  private readonly logger = inject(LoggerService).createLogger('OrderDetailComponent');

  private cdr = inject(ChangeDetectorRef);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private orderService = inject(OrderService);
  private orderToCart = inject(OrderToCartService);
  private alertService = inject(AlertService);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  // Loading state
  isLoading = signal(true);
  /** Why no order is shown: it does not exist for this user, or loading failed. */
  loadError = signal<'not-found' | 'failed' | null>(null);

  // Breadcrumb items
  breadcrumbItems: BreadcrumbItem[] = [
    { label: 'My orders', route: this.ordersRoute() }
  ];

  // Order data
  order = signal<OrderDetail | null>(null);
  isDraft = signal(false);
  /** True while the order's lines are being put into the cart. */
  isAddingToCart = signal(false);
  private rawOrder: Order | null = null;

  /** "Add to Cart" (draft) and "Repeat order" are for users who can order. */
  get canShop(): boolean {
    return this.authService.canShop();
  }

  ngOnInit(): void {
    this.route.paramMap
      .pipe(takeUntil(this.destroy$))
      .subscribe(params => {
        const orderId = params.get('id');
        if (orderId) {
          this.loadItem(orderId);
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  retry(): void {
    const orderId = this.route.snapshot.paramMap.get('id');
    if (orderId) {
      this.loadItem(orderId);
    }
  }

  private loadItem(id: string): void {
    this.isLoading.set(true);
    this.loadError.set(null);

    this.orderService.getOrder(id).subscribe({
      next: (order) => {
        if (order) {
          this.rawOrder = order;
          this.order.set(this.mapOrderToDetail(order));
          this.isDraft.set(order.isDraft === true || order.status === 'draft');
          this.updateBreadcrumbs('Order', String(order.orderNumber || order.id));
        } else {
          this.order.set(null);
          this.loadError.set('not-found');
        }
        this.isLoading.set(false);
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Failed to load order:', error);
        this.order.set(null);
        this.loadError.set(error?.status === 404 ? 'not-found' : 'failed');
        this.isLoading.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  private updateBreadcrumbs(type: string, ref: string): void {
    this.breadcrumbItems = [
      { label: 'My orders', route: this.ordersRoute() },
      { label: 'History', route: this.listRoute() },
      { label: `${type} #${ref}` }
    ];
  }

  private mapOrderToDetail(order: Order): OrderDetail {
    // Group items into product groups. Agent orders: one group per managed
    // client (like the admin's order view); ordinary orders: a single group.
    const productGroups: OrderDetailProductGroup[] = [];

    if (order.items && order.items.length > 0) {
      const toProduct = (item: NonNullable<Order['items']>[number]): OrderDetailProduct => ({
        partNo: item.product?.partNo || '',
        productName: item.product?.name || '',
        weight: item.product?.weight || '-',
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: '-',
        price: item.subtotal
      });

      const hasOnBehalf = order.items.some(i => i.onBehalfOfClient);
      if (hasOnBehalf) {
        const byClient = new Map<string, { name: string; items: OrderDetailProduct[] }>();
        for (const item of order.items) {
          const c = item.onBehalfOfClient;
          const key = c ? `client-${c.id}` : 'own';
          const name = c ? `Customer: ${c.name}${c.code ? ` (${c.code})` : ''}` : 'My company';
          if (!byClient.has(key)) {
            byClient.set(key, { name, items: [] });
          }
          byClient.get(key)!.items.push(toProduct(item));
        }
        for (const [id, group] of byClient) {
          productGroups.push({ id, name: group.name, isExpanded: true, products: group.items });
        }
      } else {
        productGroups.push({
          id: 'default',
          name: 'Order Items',
          isExpanded: true,
          products: order.items.map(toProduct)
        });
      }
    }

    // Map logs
    const logMessages: OrderDetailLogMessage[] = (order.logs || []).map(log => ({
      status: this.getStatusLabel(log.newStatus),
      statusVariant: this.getLogStatusVariant(log.newStatus),
      dateTime: this.formatDateTime(log.createdAt),
      user: 'System',
      message: log.comment || `Status changed from ${log.previousStatus} to ${log.newStatus}`
    }));

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      type: 'order',
      internalRef: String(order.orderNumber || order.id),
      dateCreated: this.formatDate(order.createdAt),
      partsOrdered: (order.items || []).reduce((sum, item) => sum + (item.quantity || 0), 0),
      status: order.status,
      onBehalfOf: (order.onBehalfOfClientNames ?? []).join(', ') || null,
      checkoutReference: order.checkoutReference ?? null,
      productGroups,
      totalPrice: (order.totalAmount ?? 0) + (order.deliveryCost ?? 0),
      deliveryCost: order.deliveryCost ?? null,
      logMessages,
      trackingNumber: order.trackingNumber || null,
      trackingCarrier: order.trackingCarrier || null,
      trackingUrl: order.trackingUrl || null,
      dispatchedAt: order.dispatchedAt ? this.formatDate(order.dispatchedAt) : null,
      paidAt: order.paidAt ?? null,
      orderConfirmation: this.latestOrderConfirmation(order),
      trackingEvents: (((order as any).trackingEvents || []) as Array<any>).map(e => ({
        id: e.id,
        status: e.status,
        statusLabel: this.formatTrackingStatus(e.status),
        description: e.description ?? null,
        location: e.location ?? null,
        occurredAt: this.formatDateTime(e.occurredAt),
      })),
    };
  }

  /** The ERP may send a confirmation again (e.g. after a change): offer the newest. */
  private latestOrderConfirmation(order: Order): OrderDocument | null {
    return (order.documents ?? [])
      .filter(d => d.type === 'order_confirmation')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)[0] ?? null;
  }

  formatTrackingStatus(status: string): string {
    return (status || '').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  }

  private formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  }

  private formatDateTime(dateStr: string): string {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${day}-${month}-${year} | ${hours}:${minutes}`;
  }

  // Canonical status colors: keep in sync with the orders list badge mapping.
  private getLogStatusVariant(status: string): BadgeVariant {
    const variants: Record<string, BadgeVariant> = {
      'draft': 'secondary',
      'new': 'info',
      'in_process': 'warning',
      'waiting_for_payment': 'orange',
      'paid': 'success',
      'ready_for_shipment': 'teal',
      'shipped': 'blue',
      'delivered': 'success',
      'canceled': 'danger',
      'reversal': 'dark'
    };
    return variants[(status || '').toLowerCase()] || 'secondary';
  }

  // Navigation
  goBack(): void {
    this.router.navigate([this.listRoute()]);
  }

  /**
   * Order list of the area this page is opened in. The page is routed under both
   * /customer and /customer-admin, and a plain customer may not open the latter.
   */
  private ordersRoute(): string {
    return this.router.url.startsWith('/customer-admin') ? '/customer-admin/orders' : '/customer/orders';
  }

  /** The list this order is shown in: drafts, archive or the order list itself. */
  private listRoute(): string {
    if (this.isDraft()) {
      return `${this.ordersRoute()}/drafts`;
    }
    return this.rawOrder?.isArchived ? `${this.ordersRoute()}/archive` : this.ordersRoute();
  }

  // Actions
  onDownloadPdf(): void {
    const order = this.order();
    if (!order?.id) return;
    this.openPdf(this.orderService.exportOrderPdf(String(order.id)), 'Failed to generate PDF.');
  }

  onDownloadOrderConfirmation(): void {
    const order = this.order();
    const confirmation = order?.orderConfirmation;
    if (!order?.id || !confirmation) return;
    this.openPdf(
      this.orderService.getOrderDocument(String(order.id), confirmation.id),
      'Failed to download the order confirmation.'
    );
  }

  /** Opens a PDF response in a new tab (click handlers only, so always in the browser). */
  private openPdf(pdf$: Observable<Blob>, errorMessage: string): void {
    pdf$.subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => window.URL.revokeObjectURL(url), 60000);
      },
      error: (err) => {
        this.logger.error('Download failed:', err);
        this.alertService.error(errorMessage);
      }
    });
  }

  /**
   * "Add to Cart" of a draft and "Repeat order" of a placed order: the lines go into
   * the current cart at today's prices, through the cart's own checks, as in the old
   * shop; what could not be added is listed, then the cart opens.
   */
  async onAddToCart(): Promise<void> {
    if (!this.rawOrder || this.isAddingToCart()) return;
    this.isAddingToCart.set(true);
    try {
      await this.orderToCart.addToCart(this.rawOrder);
    } finally {
      this.isAddingToCart.set(false);
    }
  }

  // Toggle product group expansion
  toggleProductGroup(groupId: string): void {
    const current = this.order();
    if (current?.productGroups) {
      this.order.set({
        ...current,
        productGroups: current.productGroups.map(g =>
          g.id === groupId ? { ...g, isExpanded: !g.isExpanded } : g
        )
      });
    }
  }

  getStatusBadgeVariant(status: string): 'success' | 'warning' | 'danger' | 'info' | 'secondary' {
    const variants: Record<string, 'success' | 'warning' | 'danger' | 'info' | 'secondary'> = {
      'draft': 'secondary',
      'new': 'info',
      'in_process': 'warning',
      'waiting_for_payment': 'warning',
      'paid': 'success',
      'ready_for_shipment': 'info',
      'shipped': 'info',
      'delivered': 'success',
      'canceled': 'danger',
      'reversal': 'danger'
    };
    return variants[status.toLowerCase()] || 'secondary';
  }

  getStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      'draft': 'Draft',
      'new': 'New',
      'in_process': 'In Process',
      'waiting_for_payment': 'Waiting for Payment',
      'paid': 'Paid',
      'ready_for_shipment': 'Ready for Shipment',
      'shipped': 'Shipped',
      'delivered': 'Delivered',
      'canceled': 'Cancelled',
      'reversal': 'Reversal'
    };
    return labels[status.toLowerCase()] || status.charAt(0).toUpperCase() + status.slice(1).replace('_', ' ');
  }

  readonly formatCurrency = formatEuro;
}
