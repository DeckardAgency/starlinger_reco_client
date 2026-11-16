import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { OrderSuccessComponent } from './order-success.component';

describe('OrderSuccessComponent', () => {
  let fixture: ComponentFixture<OrderSuccessComponent>;
  let component: OrderSuccessComponent;

  function setup(queryParams: Record<string, string>): void {
    TestBed.configureTestingModule({
      imports: [OrderSuccessComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } } }
      ]
    });
    fixture = TestBed.createComponent(OrderSuccessComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
  const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();
  const title = (): string => clean(el().querySelector('.order-success__title')?.textContent);
  const details = (): string[] => Array.from(el().querySelectorAll('.order-success__detail')).map(p => clean(p.textContent));
  const primaryLink = (): HTMLAnchorElement => el().querySelector('.order-success__btn--primary') as HTMLAnchorElement;
  const orderLinks = (): HTMLAnchorElement[] => Array.from(el().querySelectorAll('.order-success__detail a'));

  describe('single order', () => {
    it('shows the order number and links to the detail page of that order', () => {
      setup({ orderNumber: 'ORD-77', orderId: '77' });

      expect(title()).toBe('Thank you for your order.');
      expect(details()).toEqual(['Order number: ORD-77']);
      expect(clean(primaryLink().textContent)).toBe('View order');
      expect(primaryLink().getAttribute('href')).toBe('/customer/orders/77');
      expect(clean(el().querySelector('.order-success__next')?.textContent)).toContain('We have received your order and');
      expect(clean(el().querySelector('.order-success__next')?.textContent)).toContain('a question about this order?');
    });

    it('links to the order list when the URL carries no order id', () => {
      setup({ orderNumber: 'ORD-77' });

      expect(details()).toEqual(['Order number: ORD-77']);
      expect(component.orders()).toEqual([{ number: 'ORD-77', id: null }]);
      expect(clean(primaryLink().textContent)).toBe('View my orders');
      expect(primaryLink().getAttribute('href')).toBe('/customer/orders');
    });

    for (const badId of ['abc', '12abc', '-3', '0', '1.5', '007', '1e3', '../admin', 'javascript:alert(1)']) {
      it(`rejects the non-numeric order id "${badId}" from the URL`, () => {
        setup({ orderNumber: 'ORD-77', orderId: badId });

        expect(component.orders()).toEqual([{ number: 'ORD-77', id: null }]);
        expect(primaryLink().getAttribute('href')).toBe('/customer/orders');
        expect(clean(primaryLink().textContent)).toBe('View my orders');
      });
    }

    it('shows no order number line when the page is opened without parameters', () => {
      setup({});

      expect(title()).toBe('Thank you for your order.');
      expect(details()).toEqual([]);
      expect(primaryLink().getAttribute('href')).toBe('/customer/orders');
    });

    it('always offers the way back to the shop and to support', () => {
      setup({ orderNumber: 'ORD-77', orderId: '77' });

      expect(el().querySelector('.order-success__btn--outline')?.getAttribute('href')).toBe('/customer/shop/products');
      expect(el().querySelector('.order-success__next a')?.getAttribute('href')).toBe('/customer/support');
    });
  });

  describe('several orders of an agent checkout', () => {
    it('lists every order with a link to its detail page and shows the checkout reference', () => {
      setup({ orderNumbers: 'ORD-101,ORD-102', orderIds: '101,102', checkoutReference: 'CHK-1' });

      expect(title()).toBe('Thank you for your orders.');
      expect(details()).toEqual(['Order numbers: ORD-101, ORD-102', 'Checkout reference: CHK-1']);
      expect(orderLinks().map(a => [clean(a.textContent), a.getAttribute('href')])).toEqual([
        ['ORD-101', '/customer/orders/101'],
        ['ORD-102', '/customer/orders/102']
      ]);
      expect(clean(el().querySelector('.order-success__next')?.textContent)).toContain('We have received your orders and');
      expect(clean(el().querySelector('.order-success__next')?.textContent)).toContain('a question about these orders?');
    });

    it('sends the main button to the order list', () => {
      setup({ orderNumbers: 'ORD-101,ORD-102', orderIds: '101,102' });

      expect(clean(primaryLink().textContent)).toBe('View my orders');
      expect(primaryLink().getAttribute('href')).toBe('/customer/orders');
      expect(details()).toEqual(['Order numbers: ORD-101, ORD-102']);
    });

    it('renders an order with a rejected or missing id as plain text', () => {
      setup({ orderNumbers: 'ORD-101,ORD-102,ORD-103', orderIds: '101,x2' });

      expect(component.orders()).toEqual([
        { number: 'ORD-101', id: 101 },
        { number: 'ORD-102', id: null },
        { number: 'ORD-103', id: null }
      ]);
      expect(orderLinks().map(a => a.getAttribute('href'))).toEqual(['/customer/orders/101']);
      expect(details()).toEqual(['Order numbers: ORD-101, ORD-102, ORD-103']);
    });

    it('ignores blank entries and surrounding spaces in the lists', () => {
      setup({ orderNumbers: ' ORD-101 , ,ORD-102,', orderIds: ' 101 ,, 102' });

      expect(component.orders()).toEqual([
        { number: 'ORD-101', id: 101 },
        { number: 'ORD-102', id: 102 }
      ]);
    });

    it('treats a batch that created one order like a single order', () => {
      setup({ orderNumbers: 'ORD-101', orderIds: '101', checkoutReference: 'CHK-1' });

      expect(title()).toBe('Thank you for your order.');
      expect(details()).toEqual(['Order number: ORD-101', 'Checkout reference: CHK-1']);
      expect(primaryLink().getAttribute('href')).toBe('/customer/orders/101');
    });

    it('prefers the plural parameters when both forms are present', () => {
      setup({ orderNumbers: 'A,B', orderIds: '1,2', orderNumber: 'C', orderId: '3' });

      expect(component.orders()).toEqual([{ number: 'A', id: 1 }, { number: 'B', id: 2 }]);
    });
  });
});
