import { formatEuro, formatPrice } from './format-utils';

/** Intl separates the amount and the currency with a no-break space. */
function plainSpaces(value: string): string {
  return value.replace(/[  ]/g, ' ');
}

describe('formatEuro', () => {
  it('puts the euro sign in front and uses German separators', () => {
    expect(formatEuro(1234.5)).toBe('€ 1.234,50');
    expect(formatEuro(1234567.891)).toBe('€ 1.234.567,89');
  });

  it('always shows two decimals', () => {
    expect(formatEuro(0)).toBe('€ 0,00');
    expect(formatEuro(7)).toBe('€ 7,00');
    expect(formatEuro(0.5)).toBe('€ 0,50');
  });

  it('rounds to cents', () => {
    expect(formatEuro(19.999)).toBe('€ 20,00');
    expect(formatEuro(0.004)).toBe('€ 0,00');
    expect(formatEuro(2.345)).toBe('€ 2,35');
  });

  it('keeps the sign of a negative amount', () => {
    expect(formatEuro(-12.3)).toBe('€ -12,30');
  });
});

describe('formatPrice', () => {
  it('formats euros the German way by default, currency after the amount', () => {
    expect(plainSpaces(formatPrice(1234.5))).toBe('1.234,50 €');
    expect(plainSpaces(formatPrice(0))).toBe('0,00 €');
  });

  it('rounds to two decimals', () => {
    expect(plainSpaces(formatPrice(9.999))).toBe('10,00 €');
  });

  it('honours another locale and currency', () => {
    expect(formatPrice(1234.5, 'en-US', 'USD')).toBe('$1,234.50');
    expect(formatPrice(1234.5, 'en-GB', 'GBP')).toBe('£1,234.50');
  });
});
