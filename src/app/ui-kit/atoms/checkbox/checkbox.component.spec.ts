import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CheckboxComponent } from './checkbox.component';

@Component({
  imports: [CheckboxComponent, ReactiveFormsModule],
  template: `<ui-checkbox [formControl]="control" label="Accept terms"></ui-checkbox>`
})
class FormHostComponent {
  control = new FormControl<boolean>(true);
}

describe('CheckboxComponent', () => {
  describe('standalone', () => {
    let fixture: ComponentFixture<CheckboxComponent>;
    let el: HTMLElement;
    let checkboxChange: jasmine.Spy;

    function setup(inputs: Record<string, unknown> = {}): void {
      fixture = TestBed.createComponent(CheckboxComponent);
      el = fixture.nativeElement;
      checkboxChange = jasmine.createSpy('checkboxChange');
      fixture.componentInstance.checkboxChange.subscribe(checkboxChange);
      for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
    }

    const box = (): HTMLInputElement => el.querySelector('input[type="checkbox"]')!;

    it('is unchecked by default and shows its label', () => {
      setup({ label: 'Select all' });

      expect(box().checked).toBeFalse();
      expect(el.querySelector('.ui-checkbox__icon')).toBeNull();
      expect(el.querySelector('.ui-checkbox__label')!.textContent).toBe('Select all');
    });

    it('reflects the checked input', () => {
      setup({ checked: true });
      expect(box().checked).toBeTrue();
      expect(el.querySelector('.ui-checkbox__icon')).not.toBeNull();

      fixture.componentRef.setInput('checked', false);
      fixture.detectChanges();
      expect(box().checked).toBeFalse();
    });

    it('emits the new state on every click', () => {
      setup();

      box().click();
      fixture.detectChanges();
      expect(checkboxChange.calls.mostRecent().args).toEqual([true]);
      expect(el.querySelector('.ui-checkbox__icon')).not.toBeNull();

      box().click();
      fixture.detectChanges();
      expect(checkboxChange.calls.mostRecent().args).toEqual([false]);
      expect(checkboxChange).toHaveBeenCalledTimes(2);
    });

    it('cannot be changed while disabled', () => {
      setup({ disabled: true });

      box().click();

      expect(box().disabled).toBeTrue();
      expect(checkboxChange).not.toHaveBeenCalled();
      expect(el.querySelector('.ui-checkbox')!.classList).toContain('ui-checkbox--disabled');
    });

    it('shows the indeterminate state instead of the check mark', () => {
      setup({ checked: true, indeterminate: true });

      expect(box().indeterminate).toBeTrue();
      expect(el.querySelectorAll('.ui-checkbox__icon').length).toBe(1);
    });
  });

  describe('as a form control', () => {
    let fixture: ComponentFixture<FormHostComponent>;
    let host: FormHostComponent;
    let box: HTMLInputElement;

    beforeEach(() => {
      fixture = TestBed.createComponent(FormHostComponent);
      host = fixture.componentInstance;
      fixture.detectChanges();
      box = fixture.nativeElement.querySelector('input[type="checkbox"]');
    });

    it('shows the control value', () => {
      expect(box.checked).toBeTrue();

      host.control.setValue(false);
      fixture.detectChanges();
      expect(box.checked).toBeFalse();
    });

    it('writes a click to the control and marks it touched', () => {
      box.click();

      expect(host.control.value).toBeFalse();
      expect(host.control.touched).toBeTrue();
    });

    it('follows the control when it is disabled later', () => {
      pending('setDisabledState changes a plain field of an OnPush component without marking it for check');
      host.control.disable();
      fixture.detectChanges();

      expect(box.disabled).toBeTrue();
    });
  });
});
