import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PriceDisplayComponent } from './price-display.component';

describe('PriceDisplayComponent', () => {
  let fixture: ComponentFixture<PriceDisplayComponent>;
  let el: HTMLElement;

  function setup(inputs: Record<string, unknown>): void {
    fixture = TestBed.createComponent(PriceDisplayComponent);
    el = fixture.nativeElement;
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  /** Text of an element with whitespace runs collapsed. */
  function text(selector: string): string | undefined {
    return el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  }

  it('formats the price in the German locale with the euro sign in front', () => {
    setup({ value: 1234.5 });

    expect(text('.ui-price-display__current')).toBe('€ 1.234,50');
  });

  it('rounds to two decimals', () => {
    setup({ value: 19.999 });

    expect(text('.ui-price-display__current')).toBe('€ 20,00');
  });

  it('shows zero as a price', () => {
    setup({ value: 0 });

    expect(text('.ui-price-display__current')).toBe('€ 0,00');
  });

  it('drops the decimals on request', () => {
    setup({ value: 1234.5, showDecimals: false });

    expect(text('.ui-price-display__current')).toBe('€ 1.235');
  });

  it('puts the currency after the amount on request', () => {
    setup({ value: 99, currency: 'EUR', currencyPosition: 'after' });

    expect(text('.ui-price-display__current')).toBe('99,00 EUR');
  });

  it('formats in another locale on request', () => {
    setup({ value: 1234.5, currency: '$', locale: 'en-US' });

    expect(text('.ui-price-display__current')).toBe('$ 1,234.50');
  });

  it('shows the label when one is given', () => {
    setup({ value: 10, label: 'Your price' });

    expect(text('.ui-price-display__label')).toBe('Your price');
  });

  describe('discount', () => {
    it('shows the original price crossed out and the rounded percentage', () => {
      setup({ value: 80, originalValue: 120 });

      expect(text('.ui-price-display__original')).toBe('€ 120,00');
      expect(text('.ui-price-display__current')).toBe('€ 80,00');
      expect(text('.ui-price-display__discount')).toBe('-33%');
      expect(el.querySelector('.ui-price-display')!.classList).toContain('ui-price-display--has-discount');
    });

    it('is not shown when the original price equals the price', () => {
      setup({ value: 80, originalValue: 80 });

      expect(el.querySelector('.ui-price-display__original')).toBeNull();
      expect(el.querySelector('.ui-price-display__discount')).toBeNull();
    });

    it('is not shown when the price is above the original price (markup)', () => {
      setup({ value: 130, originalValue: 120 });

      expect(el.querySelector('.ui-price-display__original')).toBeNull();
      expect(el.querySelector('.ui-price-display__discount')).toBeNull();
      expect(text('.ui-price-display__current')).toBe('€ 130,00');
    });

    it('is not shown without an original price', () => {
      setup({ value: 80 });

      expect(el.querySelector('.ui-price-display__discount')).toBeNull();
      expect(el.querySelector('.ui-price-display')!.classList).not.toContain('ui-price-display--has-discount');
    });

    it('follows a price change', () => {
      setup({ value: 120, originalValue: 120 });

      fixture.componentRef.setInput('value', 90);
      fixture.detectChanges();

      expect(text('.ui-price-display__discount')).toBe('-25%');
    });
  });

  it('applies size and highlight', () => {
    setup({ value: 10, size: 'xl', highlight: true });

    const root = el.querySelector('.ui-price-display')!;
    expect(root.classList).toContain('ui-price-display--xl');
    expect(root.classList).toContain('ui-price-display--highlight');
  });
});
