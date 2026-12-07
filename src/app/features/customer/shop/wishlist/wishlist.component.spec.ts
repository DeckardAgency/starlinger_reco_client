import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { WishlistComponent } from './wishlist.component';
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

describe('WishlistComponent', () => {
  let fixture: ComponentFixture<WishlistComponent>;
  let component: WishlistComponent;
  let wishlist: WishlistService;
  let cart: CartService;
  let navigate: jasmine.Spy;

  function setup(items: WishlistItem[], isAgent = false): void {
    localStorage.setItem('wishlist_items', JSON.stringify(items));
    const auth = {
      hasRole: (role: string) => isAgent && role === USER_ROLES.CLIENT_AGENT,
      sessionEnded$: EMPTY,
      currentUser$: of(null)
    };

    TestBed.configureTestingModule({
      imports: [WishlistComponent],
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
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(WishlistComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement;
  const cards = (): Element[] => Array.from(el().querySelectorAll('.wishlist-item'));
  const trimmed = (node: Element | null): string => (node?.textContent ?? '').trim();

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('lists the wishlist entries with code, name and price for the chosen quantity', () => {
    setup([wish(1, { price: 12.5, quantity: 2 }), wish(2, { price: 40 })]);

    expect(trimmed(el().querySelector('.wishlist-sheet__count'))).toBe('2');
    expect(cards().length).toBe(2);
    expect(trimmed(cards()[0].querySelector('.wishlist-item__code'))).toBe('W1');
    expect(trimmed(cards()[0].querySelector('.wishlist-item__name'))).toBe('Wish 1');
    expect(trimmed(cards()[0].querySelector('.wishlist-item__price'))).toBe('€ 25,00');
    expect(trimmed(cards()[1].querySelector('.wishlist-item__price'))).toBe('€ 40,00');
    expect(component.itemCount()).toBe(3);
  });

  it('renders no entries for an empty wishlist', () => {
    setup([]);

    expect(cards().length).toBe(0);
    expect(trimmed(el().querySelector('.wishlist-sheet__count'))).toBe('0');
  });

  it('changes the quantity of an entry and persists it', () => {
    setup([wish(1, { price: 12.5 })]);

    (cards()[0].querySelector('.ui-quantity-selector__btn--increment') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(wishlist.wishlistItems()[0].quantity).toBe(2);
    expect(JSON.parse(localStorage.getItem('wishlist_items') ?? '[]')[0].quantity).toBe(2);
    expect(trimmed(cards()[0].querySelector('.wishlist-item__price'))).toBe('€ 25,00');
  });

  it('never lowers the quantity below one through the helpers', () => {
    setup([wish(1, { quantity: 2 })]);

    component.decrementQuantity(wishlist.wishlistItems()[0]);
    component.decrementQuantity(wishlist.wishlistItems()[0]);
    expect(wishlist.wishlistItems()[0].quantity).toBe(1);

    component.incrementQuantity(wishlist.wishlistItems()[0]);
    expect(wishlist.wishlistItems()[0].quantity).toBe(2);
  });

  it('removes an entry with the delete button', () => {
    setup([wish(1), wish(2)]);

    (cards()[0].querySelector('.wishlist-item__delete') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(wishlist.wishlistItems().map(i => i.productCode)).toEqual(['W2']);
    expect(cards().length).toBe(1);
  });

  it('removes an entry when its favorite mark is switched off', () => {
    setup([wish(1), wish(2)]);

    fixture.debugElement.queryAll(By.css('ui-favorite-button'))[1].triggerEventHandler('toggleFavorite', false);

    expect(wishlist.wishlistItems().map(i => i.productCode)).toEqual(['W1']);
  });

  it('moves every entry to the cart with its quantity, empties the wishlist and opens the cart', fakeAsync(() => {
    setup([wish(1, { price: 12.5, quantity: 3 }), wish(2, { price: 40 })]);
    const closed = jasmine.createSpy('close');
    component.close.subscribe(closed);

    (el().querySelector('.wishlist-sheet__btn--add-to-cart') as HTMLButtonElement).click();

    expect(cart.cartItems().map(i => ({ id: i.product.id, code: i.product.code, name: i.product.name, price: i.product.price, quantity: i.quantity }))).toEqual([
      { id: 101, code: 'W1', name: 'Wish 1', price: 12.5, quantity: 3 },
      { id: 102, code: 'W2', name: 'Wish 2', price: 40, quantity: 1 }
    ]);
    expect(wishlist.wishlistItems()).toEqual([]);
    expect(localStorage.getItem('wishlist_items')).toBe('[]');
    expect(cart.isCartOpen()).toBeTrue();
    expect(component.isOpen()).toBeFalse();

    tick(300);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(wishlist.isWishlistOpen()).toBeFalse();
  }));

  it('adds to the quantity of a product that is already in the cart', fakeAsync(() => {
    setup([wish(1, { quantity: 3 })]);
    cart.addItem({ id: 101, code: 'W1', name: 'Wish 1', price: 10, image: PIXEL, isFavorite: false, group: '', inStock: true }, 2);

    component.onAddToCart();
    tick(300);

    expect(cart.cartItems().length).toBe(1);
    expect(cart.cartItems()[0].quantity).toBe(5);
  }));

  it('keeps the wishlist when the cart refuses the products of an agent without a selected customer', fakeAsync(() => {
    setup([wish(1), wish(2)], true);

    component.onAddToCart();
    tick(300);

    expect(cart.cartItems()).toEqual([]);
    expect(wishlist.wishlistItems().length).toBe(2);
  }));

  it('opens the wishlist page from "Show wishlist"', fakeAsync(() => {
    setup([wish(1)]);

    (el().querySelector('.wishlist-sheet__btn--show') as HTMLButtonElement).click();
    tick(300);

    expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/wishlist']);
    expect(wishlist.wishlistItems().length).toBe(1);
  }));

  it('returns to the product list from the back button', fakeAsync(() => {
    setup([wish(1)]);

    (el().querySelector('.wishlist-sheet__btn--back') as HTMLButtonElement).click();
    tick(300);

    expect(navigate).toHaveBeenCalledOnceWith(['/customer/shop/products']);
  }));

  it('closes from the close button and on a backdrop click, not on a click inside the sheet', fakeAsync(() => {
    setup([wish(1)]);
    const closed = jasmine.createSpy('close');
    component.close.subscribe(closed);
    wishlist.openWishlist();

    (el().querySelector('.wishlist-sheet__header') as HTMLElement).click();
    tick(300);
    expect(closed).not.toHaveBeenCalled();

    (el().querySelector('.wishlist-overlay') as HTMLElement).click();
    fixture.detectChanges();
    expect(el().querySelector('.wishlist-overlay--open')).toBeNull();
    tick(300);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(wishlist.isWishlistOpen()).toBeFalse();

    (el().querySelector('.wishlist-sheet__close') as HTMLButtonElement).click();
    tick(300);
    expect(closed).toHaveBeenCalledTimes(2);
    expect(navigate).not.toHaveBeenCalled();
  }));
});
