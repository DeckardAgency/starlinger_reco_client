import { PLATFORM_ID } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { WishlistService } from './wishlist.service';
import { AuthService } from '@core/auth/auth.service';
import { WishlistItem } from '@core/models/wishlist.model';

function entry(productId: number): Omit<WishlistItem, 'id'> {
  return {
    productId,
    productCode: `P${productId}`,
    productName: `Product ${productId}`,
    imageUrl: '',
    price: 10 * productId,
    quantity: 1,
    isFavorite: false
  };
}

describe('WishlistService', () => {
  let service: WishlistService;
  let sessionEnded$: Subject<void>;

  function setup(platformId: 'browser' | 'server' = 'browser'): void {
    sessionEnded$ = new Subject<void>();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platformId },
        { provide: AuthService, useValue: { sessionEnded$: sessionEnded$.asObservable() } }
      ]
    });
    service = TestBed.inject(WishlistService);
  }

  function stored(): WishlistItem[] {
    return JSON.parse(localStorage.getItem('wishlist_items') ?? 'null');
  }

  function codes(): string[] {
    return service.wishlistItems().map(item => item.productCode);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('adds a product as a favourite with the requested quantity and stores it', fakeAsync(() => {
    setup();
    service.addItem(entry(1));
    tick(1);
    service.addItem(entry(2), 4);

    expect(codes()).toEqual(['P1', 'P2']);
    expect(service.wishlistItems().map(item => item.quantity)).toEqual([1, 4]);
    expect(service.wishlistItems().every(item => item.isFavorite)).toBeTrue();
    expect(service.itemCount).toBe(2);
    expect(stored().map(item => item.productCode)).toEqual(['P1', 'P2']);
  }));

  it('does not add a product that is already on the list', fakeAsync(() => {
    setup();
    service.addItem(entry(1), 2);
    tick(1);
    service.addItem(entry(1), 9);

    expect(codes()).toEqual(['P1']);
    expect(service.wishlistItems()[0].quantity).toBe(2);
  }));

  it('changes the quantity of one entry and removes it at zero', fakeAsync(() => {
    setup();
    service.addItem(entry(1));
    tick(1);
    service.addItem(entry(2));
    const [first, second] = service.wishlistItems();

    service.updateQuantity(second.id, 6);
    expect(service.wishlistItems().map(item => item.quantity)).toEqual([1, 6]);
    expect(stored()[1].quantity).toBe(6);

    service.updateQuantity(first.id, 0);
    expect(codes()).toEqual(['P2']);
    expect(stored().map(item => item.productCode)).toEqual(['P2']);
  }));

  it('removes one entry, and clearWishlist removes all', fakeAsync(() => {
    setup();
    service.addItem(entry(1));
    tick(1);
    service.addItem(entry(2));
    tick(1);
    service.addItem(entry(3));

    service.removeItem(service.wishlistItems()[1].id);
    expect(codes()).toEqual(['P1', 'P3']);

    service.clearWishlist();
    expect(codes()).toEqual([]);
    expect(service.itemCount).toBe(0);
    expect(stored()).toEqual([]);
  }));

  it('opens and closes the wishlist popup', () => {
    setup();
    expect(service.isWishlistOpen()).toBeFalse();
    service.openWishlist();
    expect(service.isWishlistOpen()).toBeTrue();
    service.closeWishlist();
    expect(service.isWishlistOpen()).toBeFalse();
  });

  it('restores the wishlist of the previous page load', () => {
    setup();
    service.addItem(entry(1), 3);

    TestBed.resetTestingModule();
    setup();

    expect(codes()).toEqual(['P1']);
    expect(service.wishlistItems()[0].quantity).toBe(3);
  });

  it('starts empty when the stored wishlist is unreadable', () => {
    localStorage.setItem('wishlist_items', '{broken');
    setup();
    expect(service.wishlistItems()).toEqual([]);
  });

  it('is emptied and removed from storage when the session ends', () => {
    setup();
    service.addItem(entry(1));
    service.openWishlist();

    sessionEnded$.next();

    expect(service.wishlistItems()).toEqual([]);
    expect(service.isWishlistOpen()).toBeFalse();
    expect(localStorage.getItem('wishlist_items')).toBeNull();
  });

  it('neither reads nor writes storage on the server', () => {
    localStorage.setItem('wishlist_items', JSON.stringify([{ ...entry(1), id: 1 }]));
    setup('server');
    expect(service.wishlistItems()).toEqual([]);

    service.addItem(entry(2));
    sessionEnded$.next();

    expect(stored().map(item => item.productCode)).toEqual(['P1']);
  });
});
