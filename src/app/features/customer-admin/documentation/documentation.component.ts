import { Component, ChangeDetectionStrategy, ChangeDetectorRef, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BreadcrumbsComponent } from '@app/ui-kit/molecules/breadcrumbs/breadcrumbs.component';
import { BadgeComponent } from '@app/ui-kit/atoms/badge/badge.component';
import { ButtonComponent } from '@app/ui-kit/atoms/button/button.component';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { InputComponent } from '@app/ui-kit/atoms/input/input.component';
import { DocumentationService } from '@core/services/http/documentation.service';
import { Documentation } from '@core/models/documentation.model';
import { LoggerService } from '@services/logger.service';
import { ErrorStateComponent } from '@app/ui-kit/molecules/error-state/error-state.component';
import { NotificationService } from '@core/services/notification.service';

@Component({
  selector: 'app-customer-admin-documentation',
  standalone: true,
  imports: [
    ErrorStateComponent,
    CommonModule,
    FormsModule,
    BreadcrumbsComponent,
    BadgeComponent,
    ButtonComponent,
    IconComponent,
    InputComponent
  ],
  templateUrl: './documentation.component.html',
  styleUrls: ['./documentation.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DocumentationComponent implements OnInit {
  private readonly logger = inject(LoggerService).createLogger('DocumentationComponent');

  private documentationService = inject(DocumentationService);
  private cdr = inject(ChangeDetectorRef);

  isLoading = signal(true);
  /** True when the list could not be loaded: not the same as an empty list. */
  loadFailed = signal(false);
  private notification = inject(NotificationService);
  documents = signal<Documentation[]>([]);
  selectedDoc = signal<Documentation | null>(null);
  isLoadingDoc = signal(false);
  searchQuery = '';

  ngOnInit(): void {
    this.loadDocuments();
  }

  private loadDocuments(): void {
    this.onSearch();
  }

  /** Loads the list for the current search text; also the retry of a failed load. */
  onSearch(): void {
    this.isLoading.set(true);
    this.loadFailed.set(false);

    this.documentationService.getDocumentations(1, this.searchQuery || undefined, undefined, undefined, undefined, true).subscribe({
      next: (response) => {
        this.documents.set(response.documentations);
        this.isLoading.set(false);
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Failed to load documentation:', error);
        this.loadFailed.set(true);
        this.isLoading.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  onViewDoc(doc: Documentation): void {
    // Show the list item immediately (title/category/date), then fetch the full content.
    this.selectedDoc.set(doc);
    this.isLoadingDoc.set(true);

    this.documentationService.getDocumentation(String(doc.id)).subscribe({
      next: (fullDoc) => {
        // Only apply if the user hasn't closed or switched documents meanwhile.
        if (this.selectedDoc()?.id === doc.id) {
          this.selectedDoc.set(fullDoc);
        }
        this.isLoadingDoc.set(false);
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.logger.error('Failed to load documentation content:', error);
        this.notification.error('The article could not be loaded. Please try again.');
        this.isLoadingDoc.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  onCloseDoc(): void {
    this.selectedDoc.set(null);
    this.isLoadingDoc.set(false);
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

  getCategoryLabel(category: string): string {
    return category || 'General';
  }

  getExcerpt(content: string, maxLength: number = 120): string {
    if (!content) return '';
    // Strip HTML tags
    const text = content.replace(/<[^>]*>/g, '');
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength).trim() + '...';
  }
}
