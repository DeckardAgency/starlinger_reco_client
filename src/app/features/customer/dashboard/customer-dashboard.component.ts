import { Component, ChangeDetectionStrategy, ViewChild, TemplateRef, signal, AfterViewInit, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import {
  SectionHeaderComponent,
  QuickActionCardComponent,
  QuickActionCardData,
  QuickActionType,
  OrderCardComponent,
  OrderCardData,
  OrderCardStatus,
  TabsComponent,
  BadgeComponent,
  ButtonComponent,
  DropdownMenuComponent,
  DropdownMenuItem
} from '@app/ui-kit';
import { DataTableComponent, TableColumn, SortEvent } from '@app/ui-kit/organisms';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { DashboardService, DashboardOrder } from '@core/services/http/dashboard.service';
import { SupportTicketService } from '@core/services/http/support-ticket.service';
import { NotificationService } from '@core/services/notification.service';
import { SupportTicket } from '@core/models/support-ticket.model';
import { HistoryItem, HistoryStatus, HistoryType } from '@core/models/order-history.model';
import { LoggerService } from '@services/logger.service';

// Quick action cards shown at the top of the dashboard
const CUSTOMER_QUICK_ACTIONS: QuickActionCardData[] = [
  {
    type: 'new-order',
    title: 'New order',
    description: 'Initiate a spare part request by completing our custom tailored ordering solutions.',
    buttonLabel: 'Create',
    routerLink: '/customer/shop'
  },
  {
    type: 'contact-sales',
    title: 'Contact Sales Manager',
    description: 'Access direct communication channel for expert support and technical consultations.',
    buttonLabel: 'Contact'
  }
];

// Section header icons (names in the ui-kit icon registry)
const ICON_QUICK_ACTIONS = 'zap';
const ICON_ACTIVE_ORDERS = 'file-warning';
const ICON_HISTORY = 'file-check';

// Contact form model
interface ContactFormData {
  subject: string;
  message: string;
  orderId: string;
  product: string;
  attachment: File | null;
  urgency: string;
}

@Component({
    selector: 'app-customer-dashboard',
    standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    SectionHeaderComponent,
    QuickActionCardComponent,
    OrderCardComponent,
    TabsComponent,
    DataTableComponent,
    BadgeComponent,
    ButtonComponent,
    DropdownMenuComponent,
    IconComponent
  ],
  templateUrl: './customer-dashboard.component.html',
  styleUrls: ['./customer-dashboard.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CustomerDashboardComponent implements AfterViewInit, OnInit {
  private readonly logger = inject(LoggerService).createLogger('CustomerDashboardComponent');

  private dashboardService = inject(DashboardService);
  private supportTicketService = inject(SupportTicketService);
  private notification = inject(NotificationService);
  private router = inject(Router);

  @ViewChild('typeCell', { static: true }) typeCell!: TemplateRef<any>;
  @ViewChild('statusCell', { static: true }) statusCell!: TemplateRef<any>;
  @ViewChild('actionsCell', { static: true }) actionsCell!: TemplateRef<any>;

  // Quick Actions section
  quickActionsIcon = ICON_QUICK_ACTIONS;
  quickActions: QuickActionCardData[] = CUSTOMER_QUICK_ACTIONS;

  // Contact Modal state
  showContactModal = signal(false);
  isSendingContact = signal(false);
  contactFormData: ContactFormData = {
    subject: '',
    message: '',
    orderId: '',
    product: '',
    attachment: null,
    urgency: ''
  };
  selectedFileName = signal<string>('');

  // Loading states
  isLoadingOrders = signal(true);
  isLoadingHistory = signal(true);

  // Active Orders section
  activeOrdersIcon = ICON_ACTIVE_ORDERS;
  activeOrders = signal<OrderCardData[]>([]);

  // History section
  historyIcon = ICON_HISTORY;

  activeTab = signal('latest');
  sortColumn = signal<string | null>('dateCreated');
  sortDirection = signal<'asc' | 'desc' | null>('desc');
  openMenuRowId = signal<string | null>(null);

  tabs = [
    { id: 'latest', label: 'Latest' },
    { id: 'completed', label: 'Completed' },
    { id: 'cancelled', label: 'Cancelled' }
  ];

  columns = signal<TableColumn[]>([]);

  historyData = signal<HistoryItem[]>([]);

  ngOnInit(): void {
    this.loadDashboardData();
  }

  private loadDashboardData(): void {
    this.isLoadingOrders.set(true);
    this.isLoadingHistory.set(true);

    // Load recent orders
    this.dashboardService.getRecentOrders(10).subscribe({
      next: (orders) => {
        // Map orders to active orders format
        const activeOrderCards = this.mapOrdersToCards(orders);
        this.activeOrders.set(activeOrderCards);
        this.isLoadingOrders.set(false);

        // Map to history format
        const historyItems = this.mapToHistoryItems(orders);
        this.historyData.set(historyItems);
        this.isLoadingHistory.set(false);
      },
      error: (error) => {
        this.logger.error('Failed to load dashboard data:', error);
        this.notification.error('Your orders could not be loaded. Please reload the page to try again.');
        this.isLoadingOrders.set(false);
        this.isLoadingHistory.set(false);
      }
    });
  }

  private mapOrdersToCards(orders: DashboardOrder[]): OrderCardData[] {
    return orders
      .filter(o => !['delivered', 'canceled', 'reversal'].includes(o.status))
      .slice(0, 3)
      .map(order => ({
        id: order.orderNumber || order.id.slice(0, 8),
        orderId: order.id,
        type: 'order' as const,
        internalReference: order.orderNumber || order.id.slice(0, 8),
        dateCreated: this.formatDate(order.createdAt),
        partsOrdered: order.totalQuantity ?? 0,
        status: this.normalizeStatus(order.status)
      }));
  }

  private mapToHistoryItems(orders: DashboardOrder[]): HistoryItem[] {
    return orders.map(order => ({
      id: order.id,
      orderId: order.orderNumber || order.id.slice(0, 4),
      type: 'order' as HistoryType,
      dateCreated: this.formatDate(order.createdAt),
      internalReference: order.orderNumber || order.id.slice(0, 8),
      partsOrdered: order.totalQuantity ?? 0,
      amount: new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(order.totalAmount ?? 0),
      status: this.mapToHistoryStatus(order.status)
    })).sort((a, b) =>
      new Date(b.dateCreated).getTime() - new Date(a.dateCreated).getTime()
    );
  }

  private formatDate(dateString: string): string {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
  }

  private normalizeStatus(status: string): OrderCardStatus {
    const s = (status || '').toLowerCase().replace(/_/g, '-') as OrderCardStatus;
    const valid: OrderCardStatus[] = ['draft', 'new', 'in-process', 'waiting-for-payment', 'paid', 'ready-for-shipment', 'shipped', 'delivered', 'canceled', 'reversal'];
    if (valid.includes(s)) return s;
    return 'new';
  }

  private mapToHistoryStatus(status: string): HistoryStatus {
    const raw = (status || '').toLowerCase().replace(/_/g, '-');
    if (raw === 'cancelled') return 'canceled';
    const valid: HistoryStatus[] = ['draft', 'new', 'in-process', 'waiting-for-payment', 'paid', 'ready-for-shipment', 'shipped', 'delivered', 'canceled', 'reversal'];
    if (valid.includes(raw as HistoryStatus)) return raw as HistoryStatus;
    return 'new';
  }

  ngAfterViewInit(): void {
    // Set columns without Customer column for Customer view
    this.columns.set([
      { key: 'orderId', label: 'Order ID' },
      { key: 'dateCreated', label: 'Date Created', sortable: true },
      { key: 'internalReference', label: 'Internal reference number' },
      { key: 'partsOrdered', label: 'Parts ordered', align: 'right' },
      { key: 'amount', label: 'Total price', align: 'right' },
      { key: 'status', label: 'Status', template: this.statusCell },
      { key: 'actions', label: '', template: this.actionsCell }
    ]);
  }

  get filteredData(): HistoryItem[] {
    const tab = this.activeTab();
    const data = this.historyData();
    if (tab === 'completed') {
      return data.filter(item => item.status === 'delivered');
    } else if (tab === 'cancelled') {
      return data.filter(item => item.status === 'canceled' || item.status === 'reversal');
    }
    return data;
  }

  onTabChange(tabId: string): void {
    this.activeTab.set(tabId);
  }

  onSort(event: SortEvent): void {
    this.sortColumn.set(event.column);
    this.sortDirection.set(event.direction);
  }

  getTypeBadgeVariant(type: HistoryType): 'success' | 'info' {
    return type === 'order' ? 'success' : 'info';
  }

  getTypeLabel(type: HistoryType): string {
    return type === 'order' ? 'Order' : 'Manual';
  }

  getStatusBadgeVariant(status: HistoryStatus): 'success' | 'danger' | 'warning' | 'info' | 'secondary' {
    const variants: Record<HistoryStatus, 'success' | 'danger' | 'warning' | 'info' | 'secondary'> = {
      'draft': 'secondary',
      'new': 'info',
      'in-process': 'warning',
      'waiting-for-payment': 'warning',
      'paid': 'success',
      'ready-for-shipment': 'info',
      'shipped': 'info',
      'delivered': 'success',
      'canceled': 'danger',
      'reversal': 'danger'
    };
    return variants[status] || 'secondary';
  }

  getStatusLabel(status: HistoryStatus): string {
    const labels: Record<HistoryStatus, string> = {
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

  dropdownMenuItems: DropdownMenuItem[] = [
    { id: 'view', label: 'View', icon: 'eye' },
    { id: 'archive', label: 'Archive', icon: 'archive' }
  ];

  toggleMenu(rowId: string): void {
    this.openMenuRowId.set(this.openMenuRowId() === rowId ? null : rowId);
  }

  closeMenu(): void {
    this.openMenuRowId.set(null);
  }

  onMenuItemClick(itemId: string, row: HistoryItem): void {
    this.closeMenu();
    switch (itemId) {
      case 'view':
        this.router.navigate(['/customer/orders', row.id]);
        break;
      case 'archive':
        // Archive the item
        break;
    }
  }

  // Quick Action handlers
  onQuickActionClick(type: QuickActionType): void {
    if (type === 'contact-sales') {
      this.openContactModal();
    }
  }

  // Contact Modal methods
  openContactModal(): void {
    this.resetContactForm();
    this.showContactModal.set(true);
  }

  closeContactModal(): void {
    this.showContactModal.set(false);
    this.resetContactForm();
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.contactFormData.attachment = input.files[0];
      this.selectedFileName.set(input.files[0].name);
    }
  }

  onSendMessage(): void {
    const data = this.contactFormData;
    if (!data.subject.trim() || !data.message.trim()) {
      this.notification.warning('Please fill in a subject and a message.');
      return;
    }

    this.isSendingContact.set(true);
    this.supportTicketService.createSupportTicket({
      subject: data.subject.trim(),
      message: data.message.trim(),
      urgency: (data.urgency || 'medium') as SupportTicket['urgency'],
      orderId: data.orderId?.trim() || undefined,
      machine: data.product?.trim() || undefined,
      status: 'open'
    } as Partial<SupportTicket>, data.attachment).subscribe({
      next: () => {
        this.isSendingContact.set(false);
        this.notification.success('Message sent. Our team will get back to you shortly.');
        this.closeContactModal();
      },
      error: (error) => {
        this.isSendingContact.set(false);
        this.logger.error('Failed to send contact message:', error);
        this.notification.error(error?.error?.detail || 'Failed to send your message. Please try again.');
      }
    });
  }

  private resetContactForm(): void {
    this.contactFormData = {
      subject: '',
      message: '',
      orderId: '',
      product: '',
      attachment: null,
      urgency: ''
    };
    this.selectedFileName.set('');
  }
}
