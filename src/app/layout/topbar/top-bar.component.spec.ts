import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { TopBarComponent } from './top-bar.component';
import { AuthService } from '@core/auth/auth.service';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';
import { ManagedClientResponse } from '@core/services/http/agent.service';
import { MobileMenuService } from '@services/mobile-menu.service';
import { LoggerService } from '@services/logger.service';
import { User, canShop } from '@core/models';

class FakeAuthService {
  user: User | null = null;

  getCurrentUser(): User | null {
    return this.user;
  }
  hasRole(role: string): boolean {
    return !!this.user?.roles.includes(role);
  }
  canShop(): boolean {
    return canShop(this.user);
  }
}

class FakeAgentClientSelectionService {
  private subject = new BehaviorSubject<ManagedClientResponse | null>(null);
  selectedClient$ = this.subject.asObservable();
  clearSelection = jasmine.createSpy('clearSelection').and.callFake(() => this.subject.next(null));

  select(client: ManagedClientResponse | null): void {
    this.subject.next(client);
  }
}

function user(roles: string[]): User {
  return { id: 7, email: 'jane.doe@example.com', firstName: 'Jane', lastName: 'Doe', roles };
}

const acme: ManagedClientResponse = {
  id: 12, name: 'Acme Recycling', code: 'ACME', isActive: true, isArchived: false, hasActiveDeliveryAddress: true
};

describe('TopBarComponent', () => {
  let fixture: ComponentFixture<TopBarComponent>;
  let el: HTMLElement;
  let auth: FakeAuthService;
  let agentSelection: FakeAgentClientSelectionService;
  let cart: { itemCount: number; openCart: jasmine.Spy };
  let wishlist: { itemCount: number; openWishlist: jasmine.Spy };
  let mobileMenu: MobileMenuService;

  function setup(roles: string[], options: { cartItems?: number; wishlistItems?: number; selected?: ManagedClientResponse } = {}): void {
    auth = new FakeAuthService();
    auth.user = user(roles);
    agentSelection = new FakeAgentClientSelectionService();
    agentSelection.select(options.selected ?? null);
    cart = { itemCount: options.cartItems ?? 0, openCart: jasmine.createSpy('openCart') };
    wishlist = { itemCount: options.wishlistItems ?? 0, openWishlist: jasmine.createSpy('openWishlist') };

    TestBed.configureTestingModule({
      imports: [TopBarComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: AgentClientSelectionService, useValue: agentSelection },
        { provide: CartService, useValue: cart },
        { provide: WishlistService, useValue: wishlist },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn', 'error', 'debug', 'info']) }
      ]
    });
    mobileMenu = TestBed.inject(MobileMenuService);
    fixture = TestBed.createComponent(TopBarComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  /** The wishlist and cart buttons, in that order, when they are rendered. */
  function shopButtons(): HTMLButtonElement[] {
    return Array.from(el.querySelectorAll<HTMLButtonElement>(
      '.top-bar__actions > button.top-bar__action-btn:not(.top-bar__action-btn--mobile-search):not(.top-bar__action-btn--desktop-only)'
    ));
  }

  function click(target: Element | null): void {
    (target as HTMLElement).click();
    fixture.detectChanges();
  }

  describe('agent chip', () => {
    it('shows the customer the agent is ordering for and links to the customer list', () => {
      setup(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT'], { selected: acme });

      const chip = el.querySelector<HTMLAnchorElement>('a.top-bar__agent-chip')!;
      expect(chip.querySelector('.top-bar__agent-chip-label')!.textContent).toContain('On behalf of:');
      expect(chip.querySelector('.top-bar__agent-chip-name')!.textContent!.trim()).toBe('Acme Recycling');
      expect(chip.getAttribute('href')).toBe('/customer/my-clients');
      expect(chip.getAttribute('aria-label')).toBe('Ordering on behalf of Acme Recycling. Click to change.');
      expect(chip.classList).not.toContain('top-bar__agent-chip--empty');
    });

    it('clears the selection from the chip button without following the chip link', () => {
      setup(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT'], { selected: acme });
      const router = TestBed.inject(Router);
      const navigateByUrl = spyOn(router, 'navigateByUrl').and.resolveTo(true);
      const clear = el.querySelector<HTMLButtonElement>('.top-bar__agent-chip-clear')!;
      expect(clear.getAttribute('aria-label')).toBe('Clear selected customer');

      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      clear.dispatchEvent(event);
      fixture.detectChanges();

      expect(agentSelection.clearSelection).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBeTrue();
      expect(navigateByUrl).not.toHaveBeenCalled();
    });

    it('replaces the chip with a "Select customer" prompt once the selection is cleared', () => {
      setup(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT'], { selected: acme });

      click(el.querySelector('.top-bar__agent-chip-clear'));

      const chip = el.querySelector<HTMLAnchorElement>('a.top-bar__agent-chip')!;
      expect(chip.classList).toContain('top-bar__agent-chip--empty');
      expect(chip.textContent!.trim()).toBe('Select customer');
      expect(chip.getAttribute('href')).toBe('/customer/my-clients');
      expect(el.querySelector('.top-bar__agent-chip-clear')).toBeNull();
    });

    it('follows a selection made elsewhere', () => {
      setup(['ROLE_USER', 'ROLE_USER_CLIENT_AGENT']);

      agentSelection.select({ ...acme, id: 13, name: 'Borealis Plastics' });
      fixture.detectChanges();

      expect(el.querySelector('.top-bar__agent-chip-name')!.textContent!.trim()).toBe('Borealis Plastics');
    });

    for (const role of ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_FINANCE', 'ROLE_ADMIN']) {
      it(`shows neither the chip nor the prompt to ${role}`, () => {
        setup(['ROLE_USER', role]);

        expect(el.querySelector('.top-bar__agent-chip')).toBeNull();
      });
    }
  });

  describe('cart and wishlist buttons', () => {
    for (const role of ['ROLE_CLIENT', 'ROLE_CLIENT_ADMIN', 'ROLE_USER_CLIENT_AGENT', 'ROLE_ADMIN']) {
      it(`are shown to ${role}`, () => {
        setup(['ROLE_USER', role]);

        expect(shopButtons().length).toBe(2);
      });
    }

    it('are hidden from a finance user', () => {
      setup(['ROLE_USER', 'ROLE_FINANCE']);

      expect(shopButtons().length).toBe(0);
      expect(el.querySelector('.top-bar__cart-count')).toBeNull();
    });

    it('are hidden from an account with ROLE_USER only', () => {
      setup(['ROLE_USER']);

      expect(shopButtons().length).toBe(0);
    });

    it('open the wishlist and the cart', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);
      const [wishlistButton, cartButton] = shopButtons();

      click(wishlistButton);
      expect(wishlist.openWishlist).toHaveBeenCalledTimes(1);
      expect(cart.openCart).not.toHaveBeenCalled();

      click(cartButton);
      expect(cart.openCart).toHaveBeenCalledTimes(1);
    });

    it('show the number of cart and wishlist items as badges', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT'], { cartItems: 3, wishlistItems: 12 });
      const [wishlistButton, cartButton] = shopButtons();

      expect(wishlistButton.querySelector('.top-bar__cart-count')!.textContent!.trim()).toBe('12');
      expect(cartButton.querySelector('.top-bar__cart-count')!.textContent!.trim()).toBe('3');
    });

    it('show no badge while the cart and the wishlist are empty', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);

      expect(el.querySelector('.top-bar__cart-count')).toBeNull();
    });
  });

  describe('notifications', () => {
    it('opens the dropdown from the bell and closes it from its close button', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);
      expect(el.querySelector('.notification-dropdown')).toBeNull();

      click(el.querySelector('.top-bar__notification > button'));
      expect(el.querySelector('.notification-dropdown')!.textContent).toContain('No new notifications');

      click(el.querySelector('.notification-dropdown__close'));
      expect(el.querySelector('.notification-dropdown')).toBeNull();
    });

    it('closes the dropdown when the backdrop is clicked', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);
      click(el.querySelector('.top-bar__notification > button'));

      click(el.querySelector('.top-bar__notification-backdrop'));

      expect(el.querySelector('.notification-dropdown')).toBeNull();
      expect(el.querySelector('.top-bar__notification-backdrop')).toBeNull();
    });
  });

  describe('mobile controls', () => {
    it('toggles the mobile menu from the hamburger button', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);

      click(el.querySelector('.top-bar__hamburger'));
      expect(mobileMenu.isOpen()).toBeTrue();

      click(el.querySelector('.top-bar__hamburger'));
      expect(mobileMenu.isOpen()).toBeFalse();
    });

    it('toggles the mobile search panel from the search button', () => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);
      expect(el.querySelector('.top-bar__mobile-search')).toBeNull();

      click(el.querySelector('.top-bar__action-btn--mobile-search'));
      expect(el.querySelector('.top-bar__mobile-search input')!.getAttribute('placeholder')).toBe('Search for anything');
      expect(el.querySelector('.top-bar')!.classList).toContain('top-bar--search-open');

      click(el.querySelector('.top-bar__action-btn--mobile-search'));
      expect(el.querySelector('.top-bar__mobile-search')).toBeNull();
    });
  });

  describe('search', () => {
    it('shows the loading indicator while a typed query is being looked up', fakeAsync(() => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);
      const input = el.querySelector<HTMLInputElement>('.top-bar__search input')!;
      expect(input.getAttribute('placeholder')).toBe('Search');

      input.value = 'panel';
      input.dispatchEvent(new Event('input'));
      tick(300);
      fixture.detectChanges();
      expect(el.querySelector('.top-bar__search ui-spinner')).not.toBeNull();

      tick(300);
      fixture.detectChanges();
      expect(el.querySelector('.top-bar__search ui-spinner')).toBeNull();
    }));

    it('does not look up a query shorter than two characters', fakeAsync(() => {
      setup(['ROLE_USER', 'ROLE_CLIENT']);
      const input = el.querySelector<HTMLInputElement>('.top-bar__search input')!;

      input.value = 'p';
      input.dispatchEvent(new Event('input'));
      tick(1000);
      fixture.detectChanges();

      expect(el.querySelector('.top-bar__search ui-spinner')).toBeNull();
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));
  });
});
