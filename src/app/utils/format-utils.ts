/** Price with the currency after the amount, as the browser formats it: "1.234,50 €". */
export function formatPrice(price: number, locale: string = 'de-DE', currency: string = 'EUR'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(price);
}

/** Shop price with the euro sign in front: "€ 1.234,50". */
export function formatEuro(value: number): string {
  return `€ ${value.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
