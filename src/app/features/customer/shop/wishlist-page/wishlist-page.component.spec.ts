import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { WishlistPageComponent } from './wishlist-page.component';
import { AuthService } from '@core/auth/auth.service';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { NotificationService } from '@core/services/notification.service';
import { USER_ROLES } from '@core/models/auth.model';
import { WishlistItem } from '@core/models/wishlist.model';
import { OrderLimitService } from '@core/services/http/order-limit.service';

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

function wish(id: number, overrides: Partial<WishlistItem> = {}): WishlistItem {
  return {
    id,
    productId: id + 100,
    productCode: `W${id}`,
    productName: `Wish ${id}`,
    imageUrl: PIXEL,
    price: 10,
    quantity: 1,
    isFavorite: true,
    ...overrides
  };
}

describe('WishlistPageComponent', () => {
  let fixture: ComponentFixture<WishlistPageComponent>;
  let component: WishlistPageComponent;
  let wishlist: WishlistService;
  let cart: CartService;

  function setup(items: WishlistItem[], isAgent = false): void {
    localStorage.setItem('wishlist_items', JSON.stringify(items));
    const auth = {
      hasRole: (role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT,
      sessionEnded$: EMPTY,
      currentUser$: of(null)
    };

    TestBed.configureTestingModule({
      imports: [WishlistPageComponent],
      providers: [
        { provide: OrderLimitService, useValue: { ordered: () => 0, load: () => undefined, refresh: () => undefined, clear: () => undefined } },
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: AgentClientSelectionService, useValue: { getSelectedClient: () => null, selectedClient$: of(null) } },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['success', 'error', 'info', 'warning']) }
      ]
    });

    wishlist = TestBed.inject(WishlistService);
    cart = TestBed.inject(CartService);
    fixture = TestBed.createComponent(WishlistPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
  const rows = (): Element[] => Array.from(el().querySelectorAll('.data-table__row:not(.data-table__row--empty)'));
  const values = (row: Element): string[] =>
    Array.from(row.querySelectorAll('.item-cell__value, .price-cell')).map(node => (node.textContent ?? '').trim());
  const count = (): string => (el().querySelector('.list-header__count')?.textContent ?? '').trim();

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('lists every wishlist entry with code, name and unit price', () => {
    setup([wish(1, { price: 12.5, quantity: 3 }), wish(2, { price: 1234.5 })]);

    expect(count()).toBe('2');
    expect(rows().map(values)).toEqual([
      ['W1', 'Wish 1', '€ 12,50'],
      ['W2', 'Wish 2', '€ 1.234,50']
    ]);
    expect(Array.from(el().querySelectorAll('.data-table__header-text')).map(h => (h.textContent ?? '').trim())).toEqual(['Item', 'Price', '']);
  });

  it('shows an empty table for an empty wishlist', () => {
    setup([]);

    expect(count()).toBe('0');
    expect(rows().length).toBe(0);
    expect(el().querySelector('.data-table__row--empty')).not.toBeNull();
  });

  it('removes an entry with its delete button and persists the change', () => {
    setup([wish(1), wish(2)]);

    (rows()[0].querySelector('.btn-delete') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(wishlist.wishlistItems().map(i => i.productCode)).toEqual(['W2']);
    expect(JSON.parse(localStorage.getItem('wishlist_items') ?? '[]').length).toBe(1);
    expect(rows().map(values)).toEqual([['W2', 'Wish 2', '€ 10,00']]);
    expect(count()).toBe('1');
  });

  it('moves every entry to the cart with its quantity, empties the wishlist and opens the cart', () => {
    setup([wish(1, { price: 12.5, quantity: 3 }), wish(2, { price: 40 })]);

    (el().querySelector('.sidebar-actions .btn--primary') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(cart.cartItems().map(i => ({ id: i.product.id, code: i.product.code, price: i.product.price, quantity: i.quantity }))).toEqual([
      { id: 101, code: 'W1', price: 12.5, quantity: 3 },
      { id: 102, code: 'W2', price: 40, quantity: 1 }
    ]);
    expect(wishlist.wishlistItems()).toEqual([]);
    expect(cart.isCartOpen()).toBeTrue();
    expect(rows().length).toBe(0);
  });

  it('keeps the wishlist when the cart refuses the products of an agent without a selected customer', () => {
    setup([wish(1), wish(2)], true);

    component.onAddToCart();

    expect(cart.cartItems()).toEqual([]);
    expect(wishlist.wishlistItems().length).toBe(2);
  });
});
