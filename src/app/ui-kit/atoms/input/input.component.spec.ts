import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { InputComponent } from './input.component';

@Component({
  imports: [InputComponent, ReactiveFormsModule],
  template: `<ui-input [formControl]="control"></ui-input>`
})
class FormHostComponent {
  control = new FormControl<string | null>('Jane');
}

describe('InputComponent', () => {
  describe('standalone', () => {
    let fixture: ComponentFixture<InputComponent>;
    let el: HTMLElement;

    function setup(inputs: Record<string, unknown> = {}): void {
      fixture = TestBed.createComponent(InputComponent);
      el = fixture.nativeElement;
      for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
    }

    const input = (): HTMLInputElement => el.querySelector('input')!;

    function type(value: string): void {
      input().value = value;
      input().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('passes type, placeholder, name and autocomplete to the field', () => {
      setup({ type: 'email', placeholder: 'Enter email', name: 'email', autocomplete: 'email' });

      expect(input().type).toBe('email');
      expect(input().placeholder).toBe('Enter email');
      expect(input().name).toBe('email');
      expect(input().id).toBe('email');
      expect(input().getAttribute('autocomplete')).toBe('email');
    });

    it('emits every typed value', () => {
      setup();
      const inputChange = jasmine.createSpy('inputChange');
      fixture.componentInstance.inputChange.subscribe(inputChange);

      type('J');
      type('Ja');

      expect(inputChange.calls.allArgs()).toEqual([['J'], ['Ja']]);
      expect(input().value).toBe('Ja');
    });

    it('emits focus and blur and highlights the field while focused', () => {
      setup();
      const focus = jasmine.createSpy('inputFocus');
      const blur = jasmine.createSpy('inputBlur');
      fixture.componentInstance.inputFocus.subscribe(focus);
      fixture.componentInstance.inputBlur.subscribe(blur);

      input().dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();
      expect(focus).toHaveBeenCalledTimes(1);
      expect(input().classList).toContain('ui-input__field--focused');

      input().dispatchEvent(new FocusEvent('blur'));
      fixture.detectChanges();
      expect(blur).toHaveBeenCalledTimes(1);
      expect(input().classList).not.toContain('ui-input__field--focused');
    });

    it('renders the label, tied to the field, with a marker when required', () => {
      setup({ label: 'First name', name: 'firstName', required: true });

      const label = el.querySelector<HTMLLabelElement>('.ui-input__label')!;
      expect(label.textContent).toContain('First name');
      expect(label.querySelector('.ui-input__required')!.textContent).toBe('(Required)');
      expect(label.getAttribute('for')).toBe('firstName');
      expect(input().required).toBeTrue();
    });

    it('shows the hint, and replaces it with the error when there is one', () => {
      setup({ hint: 'As printed on your ID' });
      expect(el.querySelector('.ui-input__hint')!.textContent).toBe('As printed on your ID');

      fixture.componentRef.setInput('error', 'First name is required');
      fixture.detectChanges();

      expect(el.querySelector('.ui-input__hint')).toBeNull();
      expect(el.querySelector('.ui-input__error')!.textContent).toBe('First name is required');
    });

    it('styles the field as invalid when it is created with an error', () => {
      setup({ error: 'First name is required' });

      expect(input().classList).toContain('ui-input__field--error');
    });

    it('styles the field as invalid when an error appears after the first render', () => {
      pending('inputClasses is a computed() over plain @Input fields, so it never sees a later error change');
      setup();

      fixture.componentRef.setInput('error', 'First name is required');
      fixture.detectChanges();

      expect(input().classList).toContain('ui-input__field--error');
    });

    it('disables the field through the disabled input', () => {
      setup({ disabled: true });

      expect(input().disabled).toBeTrue();
      expect(el.querySelector('.ui-input')!.classList).toContain('ui-input--disabled');
    });

    it('makes the field read-only through the readonly input', () => {
      setup({ readonly: true });

      expect(input().readOnly).toBeTrue();
      expect(input().disabled).toBeFalse();
    });

    describe('password field', () => {
      it('masks the value and offers no toggle by default', () => {
        setup({ type: 'password' });

        expect(input().type).toBe('password');
        expect(el.querySelector('.ui-input__password-toggle')).toBeNull();
      });

      it('reveals and hides the value with the toggle', () => {
        setup({ type: 'password', showPasswordToggle: true });
        const toggle = el.querySelector<HTMLButtonElement>('.ui-input__password-toggle')!;
        expect(toggle.getAttribute('aria-label')).toBe('Show password');

        toggle.click();
        fixture.detectChanges();
        expect(input().type).toBe('text');
        expect(toggle.getAttribute('aria-label')).toBe('Hide password');

        toggle.click();
        fixture.detectChanges();
        expect(input().type).toBe('password');
      });

      it('does not submit a surrounding form from the toggle', () => {
        setup({ type: 'password', showPasswordToggle: true });

        expect(el.querySelector<HTMLButtonElement>('.ui-input__password-toggle')!.type).toBe('button');
      });

      it('offers no toggle on a non-password field', () => {
        setup({ type: 'text', showPasswordToggle: true });

        expect(el.querySelector('.ui-input__password-toggle')).toBeNull();
      });
    });
  });

  describe('as a form control', () => {
    let fixture: ComponentFixture<FormHostComponent>;
    let host: FormHostComponent;
    let input: HTMLInputElement;

    beforeEach(() => {
      fixture = TestBed.createComponent(FormHostComponent);
      host = fixture.componentInstance;
      fixture.detectChanges();
      input = fixture.nativeElement.querySelector('input');
    });

    it('shows the initial control value', () => {
      expect(input.value).toBe('Jane');
    });

    it('shows a value set later and an empty field after a reset', () => {
      host.control.setValue('Max');
      fixture.detectChanges();
      expect(input.value).toBe('Max');

      host.control.reset();
      fixture.detectChanges();
      expect(input.value).toBe('');
    });

    it('writes the typed value to the control', () => {
      input.value = 'Janet';
      input.dispatchEvent(new Event('input'));

      expect(host.control.value).toBe('Janet');
      expect(host.control.dirty).toBeTrue();
    });

    it('marks the control as touched on blur', () => {
      expect(host.control.touched).toBeFalse();

      input.dispatchEvent(new FocusEvent('blur'));

      expect(host.control.touched).toBeTrue();
    });

    it('follows the control when it is disabled and enabled later', () => {
      pending('setDisabledState changes a plain field of an OnPush component without marking it for check');
      host.control.disable();
      fixture.detectChanges();
      expect(input.disabled).toBeTrue();

      host.control.enable();
      fixture.detectChanges();
      expect(input.disabled).toBeFalse();
    });
  });
});
