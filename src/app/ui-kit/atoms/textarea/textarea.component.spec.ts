import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TextareaComponent } from './textarea.component';

@Component({
  imports: [TextareaComponent, ReactiveFormsModule],
  template: `<ui-textarea [formControl]="control"></ui-textarea>`
})
class FormHostComponent {
  control = new FormControl<string | null>('Hello');
}

describe('TextareaComponent', () => {
  describe('standalone', () => {
    let fixture: ComponentFixture<TextareaComponent>;
    let el: HTMLElement;

    function setup(inputs: Record<string, unknown> = {}): void {
      fixture = TestBed.createComponent(TextareaComponent);
      el = fixture.nativeElement;
      for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
    }

    const area = (): HTMLTextAreaElement => el.querySelector('textarea')!;

    function type(value: string): void {
      area().value = value;
      area().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('passes placeholder, name, rows and length limit to the field', () => {
      setup({ placeholder: 'Describe the problem', name: 'message', rows: 6, maxLength: 200 });

      expect(area().placeholder).toBe('Describe the problem');
      expect(area().name).toBe('message');
      expect(area().rows).toBe(6);
      expect(area().getAttribute('maxlength')).toBe('200');
    });

    it('sets no length limit unless one is given', () => {
      setup();

      expect(area().hasAttribute('maxlength')).toBeFalse();
    });

    it('emits every typed value', () => {
      setup();
      const textareaChange = jasmine.createSpy('textareaChange');
      fixture.componentInstance.textareaChange.subscribe(textareaChange);

      type('Hi');
      type('Hi there');

      expect(textareaChange.calls.allArgs()).toEqual([['Hi'], ['Hi there']]);
    });

    it('emits focus and blur', () => {
      setup();
      const focus = jasmine.createSpy('textareaFocus');
      const blur = jasmine.createSpy('textareaBlur');
      fixture.componentInstance.textareaFocus.subscribe(focus);
      fixture.componentInstance.textareaBlur.subscribe(blur);

      area().dispatchEvent(new FocusEvent('focus'));
      area().dispatchEvent(new FocusEvent('blur'));

      expect(focus).toHaveBeenCalledTimes(1);
      expect(blur).toHaveBeenCalledTimes(1);
    });

    it('renders the label, tied to the field, with a marker when required', () => {
      setup({ label: 'Message', name: 'message', required: true });

      const label = el.querySelector<HTMLLabelElement>('.ui-textarea__label')!;
      expect(label.textContent).toContain('Message');
      expect(label.querySelector('.ui-textarea__required')!.textContent).toBe('*');
      expect(label.getAttribute('for')).toBe('message');
      expect(area().required).toBeTrue();
    });

    it('shows the hint, and replaces it with the error when there is one', () => {
      setup({ hint: 'Include the machine number' });
      expect(el.querySelector('.ui-textarea__hint')!.textContent).toBe('Include the machine number');

      fixture.componentRef.setInput('error', 'Message is required');
      fixture.detectChanges();

      expect(el.querySelector('.ui-textarea__hint')).toBeNull();
      expect(el.querySelector('.ui-textarea__error')!.textContent).toBe('Message is required');
      // The error arrives after the first render: the field must still be styled as invalid.
      expect(el.querySelector('textarea')!.classList).toContain('ui-textarea__field--error');
    });

    it('disables the field or makes it read-only through the inputs', () => {
      setup({ disabled: true });
      expect(area().disabled).toBeTrue();

      fixture.componentRef.setInput('disabled', false);
      fixture.componentRef.setInput('readonly', true);
      fixture.detectChanges();
      expect(area().disabled).toBeFalse();
      expect(area().readOnly).toBeTrue();
    });

    describe('character count', () => {
      const count = (): string | undefined =>
        el.querySelector('.ui-textarea__count')?.textContent?.replace(/\s+/g, ' ').trim();

      it('is hidden by default', () => {
        setup();

        expect(el.querySelector('.ui-textarea__count')).toBeNull();
      });

      it('counts the typed characters', () => {
        setup({ showCharCount: true });
        expect(count()).toBe('0');

        type('Hello');
        expect(count()).toBe('5');
      });

      it('shows the limit and flags the count once it is reached', () => {
        setup({ showCharCount: true, maxLength: 5 });

        type('Hell');
        expect(count()).toBe('4 / 5');
        expect(el.querySelector('.ui-textarea__count')!.classList).not.toContain('ui-textarea__count--limit');

        type('Hello');
        expect(count()).toBe('5 / 5');
        expect(el.querySelector('.ui-textarea__count')!.classList).toContain('ui-textarea__count--limit');
      });
    });
  });

  describe('as a form control', () => {
    let fixture: ComponentFixture<FormHostComponent>;
    let host: FormHostComponent;
    let area: HTMLTextAreaElement;

    beforeEach(() => {
      fixture = TestBed.createComponent(FormHostComponent);
      host = fixture.componentInstance;
      fixture.detectChanges();
      area = fixture.nativeElement.querySelector('textarea');
    });

    it('shows the control value and an empty field after a reset', () => {
      expect(area.value).toBe('Hello');

      host.control.reset();
      fixture.detectChanges();
      expect(area.value).toBe('');
    });

    it('writes the typed value to the control', () => {
      area.value = 'Hello world';
      area.dispatchEvent(new Event('input'));

      expect(host.control.value).toBe('Hello world');
    });

    it('marks the control as touched on blur', () => {
      area.dispatchEvent(new FocusEvent('blur'));

      expect(host.control.touched).toBeTrue();
    });

    it('follows the control when it is disabled later', () => {
      host.control.disable();
      fixture.detectChanges();

      expect(area.disabled).toBeTrue();
    });
  });
});
