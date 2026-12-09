import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PackPriceComponent, PackPricedProduct, packPriceLines } from './pack-price.component';

const line = (label: string, amount: string) => ({ label, amount });

describe('packPriceLines', () => {
  it('says nothing for parts sold singly', () => {
    expect(packPriceLines({ price: 5, qtyStep: null })).toEqual([]);
    expect(packPriceLines({ price: 5, qtyStep: 1 })).toEqual([]);
    expect(packPriceLines({ price: 5 })).toEqual([]);
  });

  it('gives the pack price at the regular price when the customer has no price of its own', () => {
    expect(packPriceLines({ price: 0.64, qtyStep: 100, discountedPrice: 0.64 })).toEqual([
      line('Price for pack of 100:', '€ 64,00')
    ]);
  });

  it('gives the customer\'s pack price and the regular one for a discounted part', () => {
    expect(packPriceLines({ price: 0.8, qtyStep: 100, hasDiscount: true, discountedPrice: 0.64 })).toEqual([
      line('Your price for pack of 100:', '€ 64,00'),
      line('Regular price for pack of 100:', '€ 80,00')
    ]);
  });

  it('gives only "Your price" when the customer\'s own price is the regular price', () => {
    expect(packPriceLines({ price: 12.5, qtyStep: 50, hasOwnPrice: true, hasDiscount: false, discountedPrice: 12.5 })).toEqual([
      line('Your price for pack of 50:', '€ 625,00')
    ]);
  });

  it('formats thousands and cents like the other shop prices', () => {
    expect(packPriceLines({ price: 12.345, qtyStep: 100 })).toEqual([line('Price for pack of 100:', '€ 1.234,50')]);
  });
});

@Component({
  standalone: true,
  imports: [PackPriceComponent],
  template: '<app-pack-price [product]="product()"></app-pack-price>'
})
class HostComponent {
  product = signal<PackPricedProduct>({ price: 0.64, qtyStep: 100 });
}

describe('PackPriceComponent', () => {
  it('renders a line per pack price and follows the product', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const lines = (): string[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.pack-price__line') as NodeListOf<HTMLElement>)
        .map(el => (el.textContent ?? '').replace(/\s+/g, ' ').trim());

    expect(lines()).toEqual(['Price for pack of 100: € 64,00']);

    fixture.componentInstance.product.set({ price: 3, qtyStep: 1 });
    fixture.detectChanges();
    expect(lines()).toEqual([]);
  });
});
