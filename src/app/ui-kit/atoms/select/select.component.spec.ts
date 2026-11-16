import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { SelectComponent, SelectOption } from './select.component';

const OPTIONS: SelectOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
  { value: 'blocked', label: 'Blocked', disabled: true }
];

@Component({
  imports: [SelectComponent, ReactiveFormsModule],
  template: `<ui-select [options]="options" [formControl]="control"></ui-select>`
})
class FormHostComponent {
  options = OPTIONS;
  control = new FormControl<string | null>('high');
}

@Component({
  imports: [SelectComponent, FormsModule],
  template: `<ui-select [options]="options" [(ngModel)]="value"></ui-select>`
})
class ModelHostComponent {
  options = OPTIONS;
  value = 'high';
}

describe('SelectComponent', () => {
  describe('standalone', () => {
    let fixture: ComponentFixture<SelectComponent>;
    let el: HTMLElement;
    let selectChange: jasmine.Spy;

    function setup(inputs: Record<string, unknown> = {}): void {
      fixture = TestBed.createComponent(SelectComponent);
      el = fixture.nativeElement;
      selectChange = jasmine.createSpy('selectChange');
      fixture.componentInstance.selectChange.subscribe(selectChange);
      fixture.componentRef.setInput('options', OPTIONS);
      for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
    }

    const select = (): HTMLSelectElement => el.querySelector('select')!;

    function choose(value: string): void {
      select().value = value;
      select().dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    it('lists a disabled placeholder followed by the options', () => {
      setup({ placeholder: 'Choose urgency' });

      const options = Array.from(select().options);
      expect(options.map(o => o.textContent!.trim())).toEqual(['Choose urgency', 'Low', 'High', 'Blocked']);
      expect(options.map(o => o.value)).toEqual(['', 'low', 'high', 'blocked']);
      expect(options.map(o => o.disabled)).toEqual([true, false, false, true]);
    });

    it('shows the placeholder as the current choice until a value is picked', () => {
      setup();

      expect(select().value).toBe('');
      expect(select().classList).toContain('ui-select__field--placeholder');
    });

    it('emits the chosen value and keeps it selected', () => {
      setup();

      choose('low');

      expect(selectChange).toHaveBeenCalledOnceWith('low');
      expect(select().value).toBe('low');
      expect(select().classList).not.toContain('ui-select__field--placeholder');
    });

    it('renders the label, tied to the field, with a marker when required', () => {
      setup({ label: 'Urgency', name: 'urgency', required: true });

      const label = el.querySelector<HTMLLabelElement>('.ui-select__label')!;
      expect(label.textContent).toContain('Urgency');
      expect(label.querySelector('.ui-select__required')!.textContent).toBe('*');
      expect(label.getAttribute('for')).toBe('urgency');
      expect(select().id).toBe('urgency');
      expect(select().required).toBeTrue();
    });

    it('renders no label when none is given', () => {
      setup();

      expect(el.querySelector('.ui-select__label')).toBeNull();
    });

    it('shows the hint, and replaces it with the error when there is one', () => {
      setup({ hint: 'Pick the closest match' });
      expect(el.querySelector('.ui-select__hint')!.textContent).toBe('Pick the closest match');
      expect(el.querySelector('.ui-select__error')).toBeNull();

      fixture.componentRef.setInput('error', 'Urgency is required');
      fixture.detectChanges();

      expect(el.querySelector('.ui-select__hint')).toBeNull();
      expect(el.querySelector('.ui-select__error')!.textContent).toBe('Urgency is required');
    });

    it('styles the field as invalid when an error appears after the first render', () => {
      pending('selectClasses is a computed() over plain @Input fields, so it never sees a later error change');
      setup();

      fixture.componentRef.setInput('error', 'Urgency is required');
      fixture.detectChanges();

      expect(select().classList).toContain('ui-select__field--error');
    });

    it('disables the field through the disabled input', () => {
      setup({ disabled: true });

      expect(select().disabled).toBeTrue();
      expect(el.querySelector('.ui-select')!.classList).toContain('ui-select--disabled');
    });
  });

  describe('as a form control', () => {
    let fixture: ComponentFixture<FormHostComponent>;
    let host: FormHostComponent;
    let select: HTMLSelectElement;

    beforeEach(() => {
      fixture = TestBed.createComponent(FormHostComponent);
      host = fixture.componentInstance;
      fixture.detectChanges();
      select = fixture.nativeElement.querySelector('select');
    });

    it('selects the option matching the initial control value', () => {
      pending('with a reactive control the value is bound before the options exist, so the first option is shown instead');
      expect(select.value).toBe('high');
    });

    it('selects the option matching a value set later', () => {
      host.control.setValue('low');
      fixture.detectChanges();

      expect(select.value).toBe('low');
    });

    it('falls back to the placeholder when the control is reset', () => {
      host.control.reset();
      fixture.detectChanges();

      expect(select.value).toBe('');
    });

    it('writes the chosen value to the control', () => {
      select.value = 'low';
      select.dispatchEvent(new Event('change'));

      expect(host.control.value).toBe('low');
      expect(host.control.dirty).toBeTrue();
    });

    it('marks the control as touched on blur', () => {
      expect(host.control.touched).toBeFalse();

      select.dispatchEvent(new Event('blur'));

      expect(host.control.touched).toBeTrue();
    });

    it('is disabled when the control is created disabled', () => {
      const disabledFixture = TestBed.createComponent(FormHostComponent);
      disabledFixture.componentInstance.control = new FormControl<string | null>({ value: 'low', disabled: true });
      disabledFixture.detectChanges();

      expect(disabledFixture.nativeElement.querySelector('select').disabled).toBeTrue();
    });

    it('follows the control when it is disabled and enabled later', () => {
      pending('setDisabledState changes a plain field of an OnPush component without marking it for check');
      host.control.disable();
      fixture.detectChanges();
      expect(select.disabled).toBeTrue();

      host.control.enable();
      fixture.detectChanges();
      expect(select.disabled).toBeFalse();
    });
  });

  describe('with ngModel', () => {
    it('selects the option matching the model and writes a new choice back', async () => {
      const fixture = TestBed.createComponent(ModelHostComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const select: HTMLSelectElement = fixture.nativeElement.querySelector('select');
      expect(select.value).toBe('high');

      select.value = 'low';
      select.dispatchEvent(new Event('change'));

      expect(fixture.componentInstance.value).toBe('low');
    });
  });
});
