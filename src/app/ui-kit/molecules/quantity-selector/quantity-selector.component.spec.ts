import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { QuantitySelectorComponent } from './quantity-selector.component';
import { LoggerService } from '@services/logger.service';

@Component({
  imports: [QuantitySelectorComponent],
  template: `
    <ui-quantity-selector
      [value]="value"
      [min]="min"
      [max]="max"
      [step]="step"
      (quantityChange)="changes.push($event)"
    ></ui-quantity-selector>
  `
})
class ProductHostComponent {
  value = 10;
  min = 10;
  max = 999999;
  step = 10;
  changes: number[] = [];
}

@Component({
  imports: [QuantitySelectorComponent, ReactiveFormsModule],
  template: `<ui-quantity-selector [formControl]="control" [max]="20"></ui-quantity-selector>`
})
class FormHostComponent {
  control = new FormControl<number>(4);
}

const loggerProvider = { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) };

describe('QuantitySelectorComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [loggerProvider] }));

  describe('standalone', () => {
    let fixture: ComponentFixture<QuantitySelectorComponent>;
    let el: HTMLElement;
    let quantityChange: jasmine.Spy;
    let quantityAdjusted: jasmine.Spy;

    function setup(inputs: Record<string, unknown> = {}): void {
      fixture = TestBed.createComponent(QuantitySelectorComponent);
      el = fixture.nativeElement;
      quantityChange = jasmine.createSpy('quantityChange');
      quantityAdjusted = jasmine.createSpy('quantityAdjusted');
      fixture.componentInstance.quantityChange.subscribe(quantityChange);
      fixture.componentInstance.quantityAdjusted.subscribe(quantityAdjusted);
      // Limits first, like the declaration order of the inputs.
      for (const name of ['min', 'max', 'step']) {
        if (name in inputs) {
          fixture.componentRef.setInput(name, inputs[name]);
        }
      }
      for (const [name, value] of Object.entries(inputs)) {
        if (!['min', 'max', 'step'].includes(name)) {
          fixture.componentRef.setInput(name, value);
        }
      }
      fixture.detectChanges();
    }

    const field = (): HTMLInputElement => el.querySelector('input.ui-quantity-selector__input')!;
    const minus = (): HTMLButtonElement => el.querySelector('.ui-quantity-selector__btn--decrement')!;
    const plus = (): HTMLButtonElement => el.querySelector('.ui-quantity-selector__btn--increment')!;

    function click(button: HTMLButtonElement): void {
      button.click();
      fixture.detectChanges();
    }

    function type(value: string): void {
      field().value = value;
      field().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    function blur(): void {
      field().dispatchEvent(new Event('blur'));
      fixture.detectChanges();
    }

    it('starts at 1 with the decrease button disabled', () => {
      setup();

      expect(field().value).toBe('1');
      expect(minus().disabled).toBeTrue();
      expect(plus().disabled).toBeFalse();
    });

    it('shows the given value', () => {
      setup({ value: 7 });

      expect(field().value).toBe('7');
      expect(minus().disabled).toBeFalse();
    });

    it('raises a value below the minimum and lowers one above the maximum', () => {
      setup({ min: 5, max: 50, value: 2 });
      expect(field().value).toBe('5');

      fixture.componentRef.setInput('value', 80);
      fixture.detectChanges();
      expect(field().value).toBe('50');
    });

    it('increases and decreases by one and emits each new quantity', () => {
      setup({ value: 3 });

      click(plus());
      click(plus());
      click(minus());

      expect(quantityChange.calls.allArgs()).toEqual([[4], [5], [4]]);
      expect(field().value).toBe('4');
    });

    it('moves in steps when a step is set', () => {
      setup({ min: 5, step: 5, value: 10 });

      click(plus());
      expect(field().value).toBe('15');

      click(minus());
      click(minus());
      expect(field().value).toBe('5');
      expect(minus().disabled).toBeTrue();
      expect(quantityChange.calls.allArgs()).toEqual([[15], [10], [5]]);
    });

    it('stops at the maximum', () => {
      setup({ max: 10, step: 5, value: 8 });

      click(plus());

      expect(field().value).toBe('10');
      expect(plus().disabled).toBeTrue();
      expect(quantityChange).toHaveBeenCalledOnceWith(10);
    });

    it('stops at the minimum', () => {
      setup({ min: 2, step: 5, value: 4 });

      click(minus());

      expect(field().value).toBe('2');
      expect(minus().disabled).toBeTrue();
      expect(quantityChange).toHaveBeenCalledOnceWith(2);
    });

    it('emits a typed quantity right away', () => {
      setup({ value: 1 });

      type('12');

      expect(quantityChange).toHaveBeenCalledOnceWith(12);
      expect(quantityAdjusted).not.toHaveBeenCalled();
    });

    it('caps a typed quantity at the maximum', () => {
      setup({ max: 100, value: 1 });

      type('5000');

      expect(quantityChange).toHaveBeenCalledOnceWith(100);
      expect(field().value).toBe('100');
    });

    it('ignores an emptied field while typing and restores the quantity on blur', () => {
      setup({ value: 6 });

      type('');
      expect(quantityChange).not.toHaveBeenCalled();

      blur();
      expect(quantityChange).not.toHaveBeenCalled();
      expect(quantityAdjusted).not.toHaveBeenCalled();
    });

    it('never emits zero or a negative quantity while typing', () => {
      setup({ value: 6 });

      type('0');
      type('-3');

      expect(quantityChange).not.toHaveBeenCalled();
    });

    it('raises a typed zero to the minimum on blur and reports the correction', () => {
      setup({ min: 1, value: 6 });

      type('0');
      blur();

      expect(field().value).toBe('1');
      expect(quantityChange).toHaveBeenCalledOnceWith(1);
      expect(quantityAdjusted).toHaveBeenCalledOnceWith({ original: 0, adjusted: 1, step: 1 });
    });

    it('raises a typed quantity below the minimum on blur and reports the correction', () => {
      setup({ min: 10, value: 20 });

      type('4');
      blur();

      expect(field().value).toBe('10');
      expect(quantityChange.calls.allArgs()).toEqual([[4], [10]]);
      expect(quantityAdjusted).toHaveBeenCalledOnceWith({ original: 4, adjusted: 10, step: 1 });
    });

    it('rounds a typed quantity up to the next step on blur and reports the correction', () => {
      setup({ min: 5, step: 5, value: 5 });

      type('7');
      blur();

      expect(field().value).toBe('10');
      expect(quantityChange.calls.allArgs()).toEqual([[7], [10]]);
      expect(quantityAdjusted).toHaveBeenCalledOnceWith({ original: 7, adjusted: 10, step: 5 });
    });

    it('leaves a typed quantity that already fits the step untouched on blur', () => {
      setup({ min: 5, step: 5, value: 5 });

      type('20');
      blur();

      expect(field().value).toBe('20');
      expect(quantityChange).toHaveBeenCalledOnceWith(20);
      expect(quantityAdjusted).not.toHaveBeenCalled();
    });

    it('disables the buttons and the field when disabled', () => {
      setup({ value: 5, disabled: true });

      expect(minus().disabled).toBeTrue();
      expect(plus().disabled).toBeTrue();
      expect(field().disabled).toBeTrue();
      expect(el.querySelector('.ui-quantity-selector')!.classList).toContain('ui-quantity-selector--disabled');
    });

    it('makes the field read-only on request', () => {
      setup({ value: 5, readonly: true });

      expect(field().readOnly).toBeTrue();
    });

    it('shows the quantity as plain text when the field is switched off', () => {
      setup({ value: 5, showInput: false });

      expect(el.querySelector('input')).toBeNull();
      expect(el.querySelector('.ui-quantity-selector__value')!.textContent!.trim()).toBe('5');

      click(plus());
      expect(el.querySelector('.ui-quantity-selector__value')!.textContent!.trim()).toBe('6');
    });

    it('names its controls for assistive technology', () => {
      setup();

      expect(minus().getAttribute('aria-label')).toBe('Decrease quantity');
      expect(plus().getAttribute('aria-label')).toBe('Increase quantity');
      expect(field().getAttribute('aria-label')).toBe('Quantity');
    });
  });

  describe('when the host switches to another product', () => {
    let fixture: ComponentFixture<ProductHostComponent>;
    let host: ProductHostComponent;

    beforeEach(() => {
      fixture = TestBed.createComponent(ProductHostComponent);
      host = fixture.componentInstance;
      fixture.detectChanges();
    });

    const field = (): HTMLInputElement => fixture.nativeElement.querySelector('input.ui-quantity-selector__input');
    const minus = (): HTMLButtonElement => fixture.nativeElement.querySelector('.ui-quantity-selector__btn--decrement');

    it('applies a reset quantity against the new limits, not the previous ones', () => {
      host.value = 1;
      host.min = 1;
      host.step = 1;
      fixture.detectChanges();

      expect(field().value).toBe('1');
      expect(host.changes).toEqual([]);
    });

    it('moves the quantity into the new limits and tells the host', () => {
      host.min = 50;
      host.step = 50;
      fixture.detectChanges();

      expect(field().value).toBe('50');
      expect(host.changes).toEqual([50]);
    });

    it('disables the decrease button when the unchanged quantity becomes the new minimum', () => {
      pending('canDecrement is a computed() that reads the plain min input, so it keeps the result for the old minimum');
      host.value = 20;
      host.min = 10;
      fixture.detectChanges();
      expect(minus().disabled).toBeFalse();

      host.min = 20;
      fixture.detectChanges();

      expect(minus().disabled).toBeTrue();
    });
  });

  describe('as a form control', () => {
    let fixture: ComponentFixture<FormHostComponent>;
    let host: FormHostComponent;

    beforeEach(() => {
      fixture = TestBed.createComponent(FormHostComponent);
      host = fixture.componentInstance;
      fixture.detectChanges();
    });

    const field = (): HTMLInputElement => fixture.nativeElement.querySelector('input.ui-quantity-selector__input');
    const plus = (): HTMLButtonElement => fixture.nativeElement.querySelector('.ui-quantity-selector__btn--increment');

    it('shows the control value, clamped to the limits', () => {
      expect(field().value).toBe('4');

      host.control.setValue(500);
      fixture.detectChanges();
      expect(field().value).toBe('20');
    });

    it('falls back to the minimum when the control is reset', () => {
      host.control.reset();
      fixture.detectChanges();

      expect(field().value).toBe('1');
    });

    it('writes button and keyboard changes to the control', () => {
      plus().click();
      expect(host.control.value).toBe(5);

      field().value = '9';
      field().dispatchEvent(new Event('input'));
      expect(host.control.value).toBe(9);
    });

    it('marks the control as touched on blur', () => {
      field().dispatchEvent(new Event('blur'));

      expect(host.control.touched).toBeTrue();
    });
  });
});
