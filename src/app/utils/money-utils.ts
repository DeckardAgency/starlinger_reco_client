/**
 * Rounds an amount to cents exactly like the API does (PHP 8.4 `round($value, 2)`):
 * half away from zero, where "half" is the floating-point number nearest to the decimal
 * midpoint. So 0,335 x 3 = 1.0050000000000001 becomes 1,01, while 1772,675 x 283 =
 * 501667.02499999997 stays 501667,02. A plain Math.round(value * 100) / 100 differs
 * from the API in both directions (1,005 gives 1,00), and the checkout must show the
 * cent the order is charged.
 */
export function roundCents(value: number): number {
  if (!Number.isFinite(value) || value === 0) {
    return value;
  }
  const exponent = 100;
  const sign = value > 0 ? 1 : -1;
  let integral = value > 0 ? Math.floor(value * exponent) : Math.ceil(value * exponent);
  // value * 100 may land just below a whole number it equals (e.g. 0.29 * 100 = 28.999999999999996).
  if ((integral + sign) / exponent === value) {
    integral += sign;
  }
  if (Math.abs(integral) >= 1e16) {
    return value;
  }
  if (Math.abs(value) >= Math.abs((integral + sign * 0.5) / exponent)) {
    integral += sign;
  }
  return integral / exponent;
}

/** A line's amount as the API charges it: unit price x quantity, rounded to cents. */
export function lineAmount(unitPrice: number, quantity: number): number {
  return roundCents(unitPrice * quantity);
}

/** Sum of amounts that are already in cents, without float drift (3 x 0,10 is 0,30). */
export function sumCents(amounts: number[]): number {
  return roundCents(amounts.reduce((sum, amount) => sum + amount, 0));
}
