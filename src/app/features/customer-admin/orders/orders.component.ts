import { Component, ChangeDetectionStrategy, ChangeDetectorRef, signal, computed, ViewChild, TemplateRef, AfterViewInit, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { DataTableComponent, TableColumn, SortEvent } from '@app/ui-kit/organisms/data-table/data-table.component';
import { BreadcrumbsComponent } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { BadgeComponent, BadgeVariant } from '@app/ui-kit/atoms/badge/badge.component';
import { AvatarComponent } from '@app/ui-kit/atoms/avatar/avatar.component';
import { TabsComponent, TabItem } from '@app/ui-kit/molecules/tabs/tabs.component';
import {
  ListHeaderComponent,
  TableFooterComponent,
  TableActionsDropdownComponent,
  TableAction
} from '@app/ui-kit/molecules';
import { OrderService } from '@core/services/http/order.service';
import { OrderToCartService } from '@core/services/order-to-cart.service';
import { AlertService } from '@core/services/alert.service';
import { AuthService } from '@core/auth/auth.service';
import { Order } from '@core/models/order.model';
import { LoggerService } from '@services/logger.service';
import { ErrorStateComponent } from '@app/ui-kit/molecules/error-state/error-state.component';
import { NotificationService } from '@core/services/notification.service';
import { apiErrorMessage } from '@utils/api-error';

// Display interface for the data table
/** Shown in a table cell that has no value. */
const EMPTY_CELL = '-';

/** Rows per page of the list. */
const PAGE_SIZE = 30;

interface OrderHistoryItem {
  id: number;
  type: 'order';
  dateCreated: string;
  internalRef: string;
  customer: {
    name: string;
    initials: string;
    avatar?: string;
  };
  partsOrdered: number;
  total: number;
  /** Agent orders: comma-joined managed-client names; an em-dash placeholder for ordinary orders */
  onBehalfOf: string;
  /** Agent batch checkout: reference shared by the orders placed together */
  checkoutReference: string | null;
  status: 'draft' | 'new' | 'in-process' | 'waiting-for-payment' | 'paid' | 'ready-for-shipment' | 'shipped' | 'delivered' | 'canceled' | 'reversal';
  isArchived: boolean;
  // Precomputed display fields (avoid per-row method calls in the template)
  typeLabel: string;
  statusLabel: string;
  statusVariant: BadgeVariant;
}

@Component({
  selector: 'app-customer-admin-orders',
  standalone: true,
  imports: [
    ErrorStateComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    DataTableComponent,
    BreadcrumbsComponent,
    BadgeComponent,
    AvatarComponent,
    TabsComponent,
    ListHeaderComponent,
    TableFooterComponent,
    TableActionsDropdownComponent
  ],
  templateUrl: './orders.component.html',
  styleUrls: ['./orders.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrdersComponent implements AfterViewInit, OnInit {
  private readonly logger = inject(LoggerService).createLogger('OrdersComponent');

  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);
  private orderService = inject(OrderService);
  private orderToCart = inject(OrderToCartService);
  private alertService = inject(AlertService);
  private authService = inject(AuthService);
  private notification = inject(NotificationService);

  @ViewChild('typeTemplate') typeTemplate!: TemplateRef<any>;
  @ViewChild('internalRefTemplate') internalRefTemplate!: TemplateRef<any>;
  @ViewChild('customerTemplate') customerTemplate!: TemplateRef<any>;
  @ViewChild('statusTemplate') statusTemplate!: TemplateRef<any>;
  @ViewChild('totalTemplate') totalTemplate!: TemplateRef<any>;
  @ViewChild('actionsTemplate') actionsTemplate!: TemplateRef<any>;

  // Search state
  searchQuery = signal('');

  // Loading state
  isLoading = signal(true);
  /** True when the list could not be loaded: not the same as an empty list. */
  loadFailed = signal(false);

  // Sort state (signals so the orders computed re-sorts on header clicks)
  sortColumn = signal<string | null>(null);
  sortDirection = signal<'asc' | 'desc' | null>(null);

  // Dropdown state
  openDropdownId = signal<number | null>(null);

  // Route-based filter context
  private routeFilter = signal<string | null>(null);

  // Active tab
  activeTab = signal('latest');

  // Tabs configuration - set based on route context
  tabs = signal<TabItem[]>([
    { id: 'latest', label: 'Latest' },
    { id: 'completed', label: 'Completed' },
    { id: 'cancelled', label: 'Cancelled' }
  ]);

  // Table columns
  columns: TableColumn[] = [];

  // Table actions for dropdown (set dynamically based on route context)
  tableActions: TableAction[] = [];

  // Data from API
  allOrders = signal<OrderHistoryItem[]>([]);

  // Filtered orders based on active tab, route context and search
  orders = computed(() => {
    const tab = this.activeTab();
    const all = this.allOrders();
    const filter = this.routeFilter();
    const query = this.searchQuery().toLowerCase().trim();

    let filtered: OrderHistoryItem[];

    // Route-level filtering
    if (filter === 'archive') {
      const archived = all.filter(o => o.isArchived);
      if (tab === 'completed') filtered = archived.filter(o => o.status === 'delivered');
      else if (tab === 'cancelled') filtered = archived.filter(o => o.status === 'canceled' || o.status === 'reversal');
      else filtered = archived;
    } else if (filter === 'drafts') {
      filtered = all.filter(o => o.status === 'draft' && !o.isArchived);
    } else if (tab === 'completed') {
      filtered = all.filter(o => o.status === 'delivered' && !o.isArchived);
    } else if (tab === 'cancelled') {
      filtered = all.filter(o => (o.status === 'canceled' || o.status === 'reversal') && !o.isArchived);
    } else if (!filter) {
      // "Latest" shows every submitted order regardless of status: completed and
      // cancelled tabs are just filtered views of the same list.
      filtered = all.filter(o => !o.isArchived && o.status !== 'draft');
    } else {
      filtered = all.filter(o => !o.isArchived);
    }

    // Apply search
    if (query) {
      filtered = filtered.filter(o =>
        String(o.id).toLowerCase().includes(query) ||
        o.internalRef.toLowerCase().includes(query) ||
        o.customer.name.toLowerCase().includes(query) ||
        o.onBehalfOf.toLowerCase().includes(query) ||
        (o.checkoutReference ?? '').toLowerCase().includes(query) ||
        o.dateCreated.includes(query) ||
        o.status.includes(query)
      );
    }

    // Apply sorting; default is latest first (descending id: stable even for
    // orders created on the same day, unlike the date string).
    const col = this.sortColumn();
    const dir: 'asc' | 'desc' = col ? (this.sortDirection() ?? 'desc') : 'desc';
    const sorted = [...filtered].sort((a, b) => {
      let cmp: number;
      if (col === 'dateCreated') {
        cmp = this.parseDate(a.dateCreated).getTime() - this.parseDate(b.dateCreated).getTime();
        if (cmp === 0) cmp = a.id - b.id;
      } else if (col === 'total') {
        cmp = a.total - b.total;
        if (cmp === 0) cmp = a.id - b.id;
      } else {
        cmp = a.id - b.id;
      }
      return dir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  });

  // Total count
  totalCount = computed(() => this.orders().length);

  // Paging over the filtered list
  readonly pageSize = PAGE_SIZE;
  private requestedPage = signal(1);
  /** The requested page, clamped so removing the last row of a page falls back to the previous one. */
  currentPage = computed(() => {
    const lastPage = Math.max(1, Math.ceil(this.totalCount() / PAGE_SIZE));
    return Math.min(this.requestedPage(), lastPage);
  });
  pagedOrders = computed(() => {
    const start = (this.currentPage() - 1) * PAGE_SIZE;
    return this.orders().slice(start, start + PAGE_SIZE);
  });
  showingFrom = computed(() => (this.currentPage() - 1) * PAGE_SIZE + 1);
  showingTo = computed(() => this.showingFrom() + this.pagedOrders().length - 1);

  // Page title based on route context
  pageTitle = computed(() => {
    const filter = this.routeFilter();
    if (filter === 'archive') return 'Archive';
    if (filter === 'drafts') return 'Drafts';
    if (filter === 'bin') return 'Bin';
    return 'Orders';
  });

  // Home route based on current URL context
  homeRoute = computed(() => '/customer/dashboard');

  ngOnInit(): void {
    const filter = this.route.snapshot.data['filter'] as string | undefined;
    this.routeFilter.set(filter || null);

    // Deep-linkable search (e.g. the agent's client page links here with
    // ?search=<client name>, which matches the "On behalf of" column).
    const initialSearch = this.route.snapshot.queryParamMap.get('search');
    if (initialSearch) {
      this.searchQuery.set(initialSearch);
    }

    // Plain customers (non-admin) should NOT be able to cancel/archive their own orders.
    // The shared component is also used at /customer-admin/orders for company admins.
    const isCustomerView = !this.router.url.startsWith('/customer-admin');

    // Configure table actions based on route + role. Putting an order's lines into
    // the cart ("Add to Cart" of a draft, "Repeat order" of a placed order) is for
    // users who can order.
    const canShop = this.authService.canShop();
    if (filter === 'drafts') {
      // Drafts are user-owned: keep View + Delete in both views.
      this.tableActions = [
        { id: 'view', label: 'View', icon: 'eye' },
        ...(canShop ? [{ id: 'add-to-cart', label: 'Add to Cart', icon: 'cart' }] : []),
        { id: 'delete', label: 'Delete', icon: 'trash', variant: 'danger' }
      ];
    } else if (filter === 'archive') {
      // On the archive page the orders are already archived, so the action is
      // Unarchive (not Archive). Checked before isCustomerView so plain customers
      // get Unarchive too. Submitted orders cannot be deleted (the API refuses it);
      // only drafts can.
      this.tableActions = [
        { id: 'view', label: 'View', icon: 'eye' },
        ...(canShop ? [{ id: 'repeat-order', label: 'Repeat order', icon: 'cart' }] : []),
        { id: 'unarchive', label: 'Unarchive', icon: 'archive' }
      ];
    } else if (isCustomerView) {
      // Plain customer: View + Archive (Archive is global; affects company admin's view too).
      this.tableActions = [
        { id: 'view', label: 'View', icon: 'eye' },
        ...(canShop ? [{ id: 'repeat-order', label: 'Repeat order', icon: 'cart' }] : []),
        { id: 'archive', label: 'Archive', icon: 'archive' }
      ];
    } else {
      this.tableActions = [
        { id: 'view', label: 'View', icon: 'eye' },
        ...(canShop ? [{ id: 'repeat-order', label: 'Repeat order', icon: 'cart' }] : []),
        { id: 'archive', label: 'Archive', icon: 'archive' }
      ];
    }

    // Configure tabs based on route
    if (filter === 'archive') {
      this.tabs.set([
        { id: 'all', label: 'All' },
        { id: 'completed', label: 'Completed' },
        { id: 'cancelled', label: 'Cancelled' }
      ]);
      this.activeTab.set('all');
    } else if (filter === 'drafts') {
      // Single-view page: a lone "Drafts" tab is just noise.
      this.tabs.set([]);
      this.activeTab.set('drafts');
    } else {
      this.tabs.set([
        { id: 'latest', label: 'Latest' },
        { id: 'completed', label: 'Completed' },
        { id: 'cancelled', label: 'Cancelled' }
      ]);
      this.activeTab.set('latest');
    }

    this.loadData();
  }

  ngAfterViewInit(): void {
    this.initColumns();
    this.cdr.detectChanges();
  }

  loadData(): void {
    this.isLoading.set(true);
    this.loadFailed.set(false);

    // Drafts are a server-side filter; the archive flag is not, so the other
    // pages load the whole collection and split it in the `orders` computed.
    const filter = this.routeFilter();
    const filters = filter === 'drafts' ? { isDraft: true }
      : filter === 'archive' ? {}
      : { isDraft: false };

    this.orderService.getAllOrders(filters).subscribe({
      next: (orders) => {
        // Display order (latest first + column sorting) is applied in the
        // `orders` computed, not here.
        const rows = orders.map(order => this.mapOrderToHistoryItem(order));
        this.allOrders.set(rows);
        // Agent/agency view: only show the on-behalf column when it carries data
        const showOnBehalf = rows.some(r => r.onBehalfOf !== EMPTY_CELL);
        if (showOnBehalf !== this.showOnBehalfColumn) {
          this.showOnBehalfColumn = showOnBehalf;
          if (this.customerTemplate) {
            this.initColumns();
          }
        }
        this.isLoading.set(false);
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Failed to load orders:', error);
        this.loadFailed.set(true);
        this.isLoading.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  private mapOrderToHistoryItem(order: Order): OrderHistoryItem {
    const userName = order.user ? `${order.user.firstName || ''} ${order.user.lastName || ''}`.trim() : 'Unknown';
    const initials = this.getInitials(userName);
    const status = this.mapOrderStatus(order.status, order.isDraft);

    return {
      id: order.id,
      type: 'order',
      dateCreated: this.formatDate(order.createdAt),
      internalRef: String(order.orderNumber || order.id),
      customer: {
        name: userName,
        initials
      },
      partsOrdered: order.totalQuantity ?? 0,
      // Items + delivery, net: the old shop's order amount.
      total: (order.totalAmount ?? 0) + (order.deliveryCost ?? 0),
      onBehalfOf: (order.onBehalfOfClientNames ?? []).join(', ') || EMPTY_CELL,
      checkoutReference: order.checkoutReference ?? null,
      status,
      isArchived: order.isArchived === true,
      typeLabel: this.getTypeLabel('order'),
      statusLabel: this.getStatusLabel(status),
      statusVariant: this.getStatusVariant(status)
    };
  }

  private getInitials(name: string): string {
    if (!name || name === 'Unknown') return 'U';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  }

  private formatDate(dateStr: string): string {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  }

  private parseDate(dateStr: string): Date {
    // Parse DD-MM-YYYY format
    const [day, month, year] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  private mapOrderStatus(status: string, isDraft?: boolean): OrderHistoryItem['status'] {
    if (isDraft || (status || '').toLowerCase() === 'draft') return 'draft';
    const raw = (status || '').toLowerCase().replace(/_/g, '-');
    if (raw === 'cancelled') return 'canceled';
    const valid: OrderHistoryItem['status'][] = ['draft', 'new', 'in-process', 'waiting-for-payment', 'paid', 'ready-for-shipment', 'shipped', 'delivered', 'canceled', 'reversal'];
    if (valid.includes(raw as OrderHistoryItem['status'])) return raw as OrderHistoryItem['status'];
    return 'new';
  }

  /** Set when any loaded order carries on-behalf clients (agent/agency view) */
  private showOnBehalfColumn = false;

  private initColumns(): void {
    this.columns = [
      { key: 'id', label: 'Order ID', sortable: true, width: '112px' },
      { key: 'dateCreated', label: 'Date Created', sortable: true, width: '190px' },
      { key: 'internalRef', label: 'Internal reference number', sortable: false, template: this.internalRefTemplate },
      { key: 'customer', label: 'Customer', sortable: false, template: this.customerTemplate },
      ...(this.showOnBehalfColumn
        ? [{ key: 'onBehalfOf', label: 'On behalf of', sortable: false }]
        : []),
      { key: 'partsOrdered', label: 'Parts ordered', sortable: false, width: '128px', align: 'right' },
      { key: 'total', label: 'Total', sortable: true, width: '128px', align: 'right', template: this.totalTemplate },
      { key: 'status', label: 'Status', sortable: false, width: '128px', template: this.statusTemplate },
      { key: 'actions', label: '', sortable: false, width: '64px', template: this.actionsTemplate }
    ];
  }

  onTabChange(tabId: string): void {
    this.activeTab.set(tabId);
    this.requestedPage.set(1);
  }

  onSearchChange(query: string): void {
    this.searchQuery.set(query);
    this.requestedPage.set(1);
  }

  onSortChange(event: SortEvent): void {
    this.sortColumn.set(event.column);
    this.sortDirection.set(event.direction);
    this.requestedPage.set(1);
  }

  onPageChange(page: number): void {
    this.requestedPage.set(page);
    this.closeDropdown();
  }

  onExport(): void {
    const filter = this.routeFilter();
    const filters: { status?: string[]; isDraft?: boolean; isArchived?: boolean } = {};

    if (filter === 'drafts') {
      filters.isDraft = true;
    } else if (filter === 'archive') {
      filters.isArchived = true;
    } else {
      // Active orders
      filters.isDraft = false;
      filters.status = ['new', 'in_process', 'waiting_for_payment', 'paid', 'ready_for_shipment', 'shipped'];
    }

    this.orderService.exportOrdersToExcel(
      this.sortColumn() || undefined,
      this.sortDirection() || undefined,
      this.searchQuery() ? { query: this.searchQuery() } : {},
      filters
    ).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orders-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        window.URL.revokeObjectURL(url);
      },
      error: (error) => {
        this.logger.error('Export failed:', error);
        this.notification.error('The export could not be created. Please try again.');
      }
    });
  }

  toggleDropdown(orderId: number, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    if (this.openDropdownId() === orderId) {
      this.openDropdownId.set(null);
    } else {
      this.openDropdownId.set(orderId);
    }
  }

  closeDropdown(): void {
    this.openDropdownId.set(null);
  }

  onActionClick(event: { action: TableAction; row: unknown }): void {
    const order = event.row as OrderHistoryItem;
    switch (event.action.id) {
      case 'view':
        this.onView(order);
        break;
      case 'add-to-cart':
      case 'repeat-order':
        this.onAddToCart(order);
        break;
      case 'archive':
        this.onArchive(order);
        break;
      case 'unarchive':
        this.onUnarchive(order);
        break;
      case 'delete':
        this.onDelete(order);
        break;
    }
  }

  onView(order: OrderHistoryItem): void {
    // Navigate to the correct detail route based on current context
    const basePath = this.router.url.startsWith('/customer-admin') ? '/customer-admin/orders' : '/customer/orders';
    this.router.navigate([basePath, order.id]);
    this.closeDropdown();
  }

  /**
   * "Add to Cart" (draft) and "Repeat order" (placed order): the order's lines go into
   * the current cart at today's prices, through the cart's own checks; what could not
   * be added is listed, then the cart opens.
   */
  onAddToCart(order: OrderHistoryItem): void {
    this.closeDropdown();
    this.orderService.getOrder(String(order.id)).subscribe({
      next: (fullOrder) => void this.orderToCart.addToCart(fullOrder),
      error: (error) => {
        this.logger.error('Error loading the order:', error);
        this.notification.error('The order could not be loaded. Please try again.');
      }
    });
  }

  onArchive(order: OrderHistoryItem): void {
    this.closeDropdown();
    this.orderService.updateOrder(String(order.id), { isArchived: true } as Partial<Order>).subscribe({
      next: () => {
        this.allOrders.update(list => list.filter(o => o.id !== order.id));
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Error archiving order:', error);
        this.notification.error(apiErrorMessage(error, 'The order could not be archived. Please try again.'));
      }
    });
  }

  onUnarchive(order: OrderHistoryItem): void {
    this.closeDropdown();
    this.orderService.updateOrder(String(order.id), { isArchived: false } as Partial<Order>).subscribe({
      next: () => {
        this.allOrders.update(list => list.filter(o => o.id !== order.id));
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Error unarchiving order:', error);
        this.notification.error(apiErrorMessage(error, 'The order could not be restored from the archive. Please try again.'));
      }
    });
  }

  async onDelete(order: OrderHistoryItem): Promise<void> {
    const confirmed = await this.alertService.confirm(
      `Are you sure you want to delete order "${order.internalRef}"?`,
      'Delete'
    );
    if (!confirmed) {
      this.closeDropdown();
      return;
    }
    this.orderService.deleteOrder(String(order.id)).subscribe({
      next: () => {
        this.allOrders.update(list => list.filter(o => o.id !== order.id));
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Error deleting order:', error);
        this.notification.error(apiErrorMessage(error, 'The order could not be deleted. Please try again.'));
      }
    });
    this.closeDropdown();
  }

  getTypeLabel(type: string): string {
    return 'Order';
  }

  getStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      'draft': 'Draft',
      'new': 'New',
      'in-process': 'In Process',
      'waiting-for-payment': 'Waiting for Payment',
      'paid': 'Paid',
      'ready-for-shipment': 'Ready for Shipment',
      'shipped': 'Shipped',
      'delivered': 'Delivered',
      'canceled': 'Cancelled',
      'reversal': 'Reversal'
    };
    return labels[status] || status;
  }

  // Canonical status colors: keep in sync with the admin client's badge mapping.
  getStatusVariant(status: string): BadgeVariant {
    const variants: Record<string, BadgeVariant> = {
      'draft': 'secondary',
      'new': 'info',
      'in-process': 'warning',
      'waiting-for-payment': 'orange',
      'paid': 'success',
      'ready-for-shipment': 'teal',
      'shipped': 'blue',
      'delivered': 'success',
      'canceled': 'danger',
      'reversal': 'dark'
    };
    return variants[status] || 'secondary';
  }
}
