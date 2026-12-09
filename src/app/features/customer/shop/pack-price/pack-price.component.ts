import { Component, ChangeDetectionStrategy, computed, input } from '@angular/core';
import { ShopProduct } from '@core/models/shop-product.model';
import { formatEuro } from '@utils/format-utils';

/** What the pack lines are worked out from. */
export type PackPricedProduct = Pick<ShopProduct, 'price' | 'qtyStep' | 'discountedPrice' | 'hasDiscount' | 'hasOwnPrice'>;

export interface PackPriceLine {
  label: string;
  /** Formatted with the shop's euro formatter. */
  amount: string;
}

/**
 * The old shop's price per pack for parts sold in steps (qtyStep above 1): "Your price for
 * pack of 100" when the customer has its own or a discounted price, plus "Regular price for
 * pack of 100" when the regular price differs; otherwise "Price for pack of 100". None for
 * parts sold singly.
 */
export function packPriceLines(product: PackPricedProduct): PackPriceLine[] {
  const step = product.qtyStep ?? 0;
  if (step <= 1) {
    return [];
  }
  const regular = step * product.price;
  if (!product.hasDiscount && !product.hasOwnPrice) {
    return [{ label: `Price for pack of ${step}:`, amount: formatEuro(regular) }];
  }

  const yours = step * (product.hasDiscount ? product.discountedPrice ?? product.price : product.price);
  const lines = [{ label: `Your price for pack of ${step}:`, amount: formatEuro(yours) }];
  if (Math.round(yours * 100) !== Math.round(regular * 100)) {
    lines.push({ label: `Regular price for pack of ${step}:`, amount: formatEuro(regular) });
  }
  return lines;
}

/** The pack lines under a part's unit price; renders nothing for parts sold singly. */
@Component({
  selector: 'app-pack-price',
  standalone: true,
  template: `
    @for (line of lines(); track line.label) {
      <p class="pack-price__line">{{ line.label }} <span class="pack-price__amount">{{ line.amount }}</span></p>
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 2px; }
    :host:empty { display: none; }
    .pack-price__line { margin: 0; font-size: 13px; line-height: 18px; color: #52525b; }
    .pack-price__amount { font-weight: 600; color: #18181b; white-space: nowrap; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PackPriceComponent {
  readonly product = input.required<PackPricedProduct>();
  readonly lines = computed(() => packPriceLines(this.product()));
}
