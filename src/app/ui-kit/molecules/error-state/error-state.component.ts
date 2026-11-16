import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { EmptyStateComponent, EmptyStateSize } from '../empty-state/empty-state.component';

/**
 * Shown in place of content that could not be loaded: says so and offers a retry.
 * A failed load must not look like an empty list.
 */
@Component({
  selector: 'ui-error-state',
  standalone: true,
  imports: [EmptyStateComponent],
  template: `
    <div role="alert">
      <ui-empty-state
        icon="error"
        [title]="title"
        [description]="description"
        [actionLabel]="showRetry ? retryLabel : ''"
        [size]="size"
        (actionClick)="retry.emit()"
      ></ui-empty-state>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ErrorStateComponent {
  @Input() title = 'Could not load the data';
  @Input() description = 'Please try again.';
  @Input() retryLabel = 'Retry';
  /** False for failures a retry cannot fix, such as a page that does not exist. */
  @Input() showRetry = true;
  @Input() size: EmptyStateSize = 'md';

  @Output() retry = new EventEmitter<void>();
}
