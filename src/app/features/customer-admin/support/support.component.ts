import { Component, ChangeDetectionStrategy, ChangeDetectorRef, OnInit, HostListener, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BreadcrumbsComponent } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { BadgeComponent } from '@app/ui-kit/atoms/badge/badge.component';
import { ButtonComponent } from '@app/ui-kit/atoms/button/button.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { DrawerComponent } from '@app/ui-kit/organisms/drawer/drawer.component';
import { FormFieldComponent } from '@app/ui-kit/molecules';
import { InputComponent } from '@app/ui-kit/atoms/input/input.component';
import { SelectComponent } from '@app/ui-kit/atoms/select/select.component';
import { SupportTicketService } from '@core/services/http/support-ticket.service';
import {
  SupportTicket,
  SupportTicketFormErrors,
  supportTicketErrorsFrom,
  validateSupportTicket
} from '@core/models/support-ticket.model';
import { LoggerService } from '@services/logger.service';
import { ErrorStateComponent } from '@app/ui-kit/molecules/error-state/error-state.component';

// Display row: API ticket + precomputed labels (avoid per-row method calls in the template)
interface SupportTicketRow extends SupportTicket {
  statusLabel: string;
  statusVariant: 'success' | 'warning' | 'info' | 'secondary';
  urgencyLabel: string;
  urgencyVariant: 'success' | 'warning' | 'danger';
  createdAtLabel: string;
}

@Component({
  selector: 'app-customer-admin-support',
  standalone: true,
  imports: [
    ErrorStateComponent,
    CommonModule,
    FormsModule,
    BreadcrumbsComponent,
    BadgeComponent,
    ButtonComponent,
    IconComponent,
    DrawerComponent,
    FormFieldComponent,
    InputComponent,
    SelectComponent
  ],
  templateUrl: './support.component.html',
  styleUrls: ['./support.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupportComponent implements OnInit {
  private readonly logger = inject(LoggerService).createLogger('SupportComponent');

  private supportTicketService = inject(SupportTicketService);
  private cdr = inject(ChangeDetectorRef);

  isLoading = signal(true);
  /** True when the tickets could not be loaded: not the same as having none. */
  loadFailed = signal(false);
  tickets = signal<SupportTicketRow[]>([]);
  showCreateDrawer = signal(false);
  selectedTicket = signal<SupportTicketRow | null>(null);

  /** Messages shown under the fields of the ticket form. */
  formErrors = signal<SupportTicketFormErrors>({});
  isSubmitting = signal(false);

  // Form data for new ticket
  formData = {
    subject: '',
    message: '',
    urgency: 'medium' as 'low' | 'medium' | 'high'
  };

  urgencyOptions = [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' }
  ];

  ngOnInit(): void {
    this.loadTickets();
  }

  loadTickets(): void {
    this.isLoading.set(true);

    this.supportTicketService.getSupportTickets().subscribe({
      next: (response) => {
        this.tickets.set(response.tickets.map(ticket => this.mapTicketToRow(ticket)));
        this.loadFailed.set(false);
        this.isLoading.set(false);
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Failed to load support tickets:', error);
        this.loadFailed.set(true);
        this.isLoading.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  onCreateTicket(): void {
    this.resetForm();
    this.showCreateDrawer.set(true);
  }

  onCloseDrawer(): void {
    this.showCreateDrawer.set(false);
    this.selectedTicket.set(null);
    this.resetForm();
  }

  onViewTicket(ticket: SupportTicketRow): void {
    this.selectedTicket.set(ticket);
  }

  // Re-sync the list when returning to the tab, so status changes made elsewhere
  // show up without a manual full-page refresh.
  @HostListener('window:focus')
  onWindowFocus(): void {
    this.loadTickets();
  }

  onCloseDetail(): void {
    this.selectedTicket.set(null);
  }

  onSubmitTicket(): void {
    if (this.isSubmitting()) {
      return;
    }
    const errors = validateSupportTicket(this.formData);
    this.formErrors.set(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    const ticketData = {
      subject: this.formData.subject.trim(),
      message: this.formData.message.trim(),
      urgency: this.formData.urgency,
      status: 'open' as const
    };

    this.isSubmitting.set(true);
    this.supportTicketService.createSupportTicket(ticketData).subscribe({
      next: (newTicket) => {
        this.isSubmitting.set(false);
        this.tickets.update(tickets => [this.mapTicketToRow(newTicket), ...tickets]);
        this.onCloseDrawer();
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Failed to create support ticket:', error);
        this.isSubmitting.set(false);
        // The form stays open with the typed text and says what the API objects to.
        this.formErrors.set(supportTicketErrorsFrom(error));
        this.cdr.markForCheck();
      }
    });
  }

  /** A field message disappears as soon as its field is edited. */
  clearFieldError(field: 'subject' | 'message'): void {
    if (this.formErrors()[field]) {
      this.formErrors.update(errors => ({ ...errors, [field]: undefined }));
    }
  }

  private mapTicketToRow(ticket: SupportTicket): SupportTicketRow {
    return {
      ...ticket,
      statusLabel: this.getStatusLabel(ticket.status),
      statusVariant: this.getStatusVariant(ticket.status),
      urgencyLabel: this.getUrgencyLabel(ticket.urgency),
      urgencyVariant: this.getUrgencyVariant(ticket.urgency),
      createdAtLabel: this.formatDate(ticket.createdAt)
    };
  }

  private resetForm(): void {
    this.formErrors.set({});
    this.formData = {
      subject: '',
      message: '',
      urgency: 'medium'
    };
  }

  getStatusLabel(status: string): string {
    switch (status) {
      case 'open': return 'Open';
      case 'in_progress': return 'In Progress';
      case 'resolved': return 'Resolved';
      case 'closed': return 'Closed';
      default: return status;
    }
  }

  getStatusVariant(status: string): 'success' | 'warning' | 'info' | 'secondary' {
    switch (status) {
      case 'open': return 'info';
      case 'in_progress': return 'warning';
      case 'resolved': return 'success';
      case 'closed': return 'secondary';
      default: return 'secondary';
    }
  }

  getUrgencyLabel(urgency: string): string {
    return urgency.charAt(0).toUpperCase() + urgency.slice(1);
  }

  getUrgencyVariant(urgency: string): 'success' | 'warning' | 'danger' {
    switch (urgency) {
      case 'low': return 'success';
      case 'medium': return 'warning';
      case 'high': return 'danger';
      default: return 'warning';
    }
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }
}
