import { Component, ChangeDetectionStrategy, Input, ContentChild, TemplateRef } from '@angular/core';
import { CommonModule } from '@angular/common';

export type FormFieldLayout = 'vertical' | 'horizontal';

// A counter, not a random number: server and browser render the same ids.
let nextFieldId = 0;

@Component({
  selector: 'ui-form-field',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './form-field.component.html',
  styleUrls: ['./form-field.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FormFieldComponent {
  @Input() label = '';
  @Input() hint = '';
  @Input() error = '';
  @Input() required = false;
  @Input() name = '';
  @Input() layout: FormFieldLayout = 'vertical';
  @Input() labelWidth = '133px';

  @ContentChild('prefix') prefixTemplate?: TemplateRef<unknown>;
  @ContentChild('suffix') suffixTemplate?: TemplateRef<unknown>;

  /** Generated once: the label must point at the same id on every render. */
  private readonly generatedId = `field-${nextFieldId++}`;

  get fieldId(): string {
    return this.name || this.generatedId;
  }

  get containerClasses(): string[] {
    const classes = ['ui-form-field', `ui-form-field--${this.layout}`];
    if (this.error) {
      classes.push('ui-form-field--error');
    }
    return classes;
  }
}
