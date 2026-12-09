import { lineAmount, roundCents, sumCents } from './money-utils';

describe('money utils (rounding like the API)', () => {
  it('rounds half away from zero at the cent the API charges', () => {
    expect(roundCents(1.005)).toBe(1.01);
    expect(roundCents(0.285)).toBe(0.29);
    expect(roundCents(2.675)).toBe(2.68);
    expect(roundCents(-1.005)).toBe(-1.01);
    expect(roundCents(0.004)).toBe(0);
    expect(roundCents(0.005)).toBe(0.01);
  });

  it('keeps a product that only looks like a midpoint below it, as PHP 8.4 does', () => {
    // 1772.675 x 283 is 501667.02499999997 in floating point: the API charges ,02.
    expect(lineAmount(1772.675, 283)).toBe(501667.02);
    expect(lineAmount(12.9825, 278)).toBe(3609.13);
  });

  it('rounds each line before it is summed', () => {
    expect(lineAmount(0.335, 3)).toBe(1.01);
    expect(lineAmount(0.07, 3)).toBe(0.21);
    expect(sumCents([lineAmount(0.335, 3), lineAmount(0.335, 3), lineAmount(0.335, 3)])).toBe(3.03);
    expect(sumCents([0.1, 0.1, 0.1])).toBe(0.3);
  });

  it('leaves whole cents and odd values alone', () => {
    expect(roundCents(17.5)).toBe(17.5);
    expect(roundCents(0)).toBe(0);
    expect(roundCents(Number.NaN)).toBeNaN();
  });
});
