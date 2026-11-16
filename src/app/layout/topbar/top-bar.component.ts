import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule, NgOptimizedImage } from '@angular/common';
import { RouterModule } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';
import { MobileMenuService } from '@services/mobile-menu.service';
import { CartService } from '@core/services/cart.service';
import { WishlistService } from '@core/services/wishlist.service';
import { AuthService } from '@core/auth/auth.service';
import { AgentClientSelectionService } from '@core/services/agent-client-selection.service';

@Component({
    selector: 'app-top-bar',
    standalone: true,
    imports: [CommonModule, NgOptimizedImage, RouterModule, IconComponent],
    templateUrl: './top-bar.component.html',
    styleUrls: ['./top-bar.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class TopBarComponent {
    // inject() (not constructor DI): these are used by field initializers below,
    // which run before constructor parameters are assigned.
    private agentSelection = inject(AgentClientSelectionService);

    /**
     * Agent context: the managed client currently being ordered for. Shown as
     * a persistent chip so the agent always sees who they act on behalf of
     * (the service clears it automatically for non-agent users).
     */
    readonly agentClient = toSignal(this.agentSelection.selectedClient$, { initialValue: null });

    constructor(
        private mobileMenuService: MobileMenuService,
        public cartService: CartService,
        public wishlistService: WishlistService,
        public authService: AuthService
    ) {}

    clearAgentClient(event: Event): void {
        // The chip itself is a link to /customer/my-clients
        event.preventDefault();
        event.stopPropagation();
        this.agentSelection.clearSelection();
    }

    /** Agents see a "Select client" prompt in the top bar when nothing is selected. */
    get isAgentUser(): boolean {
        return this.authService.hasRole('ROLE_USER_CLIENT_AGENT');
    }

    /** Show cart/wishlist for users who can place orders (see AuthService.SHOP_ROLES). */
    get isCustomer(): boolean {
        return this.authService.canShop();
    }

    get cartItemCount(): number {
        return this.cartService.itemCount;
    }

    get wishlistItemCount(): number {
        return this.wishlistService.itemCount;
    }

    /** Accessible names of the icon-only buttons, with the item count when there is one. */
    get cartLabel(): string {
        const count = this.cartItemCount;
        return count > 0 ? `Open cart, ${count} ${count === 1 ? 'item' : 'items'}` : 'Open cart';
    }

    get wishlistLabel(): string {
        const count = this.wishlistItemCount;
        return count > 0 ? `Open wishlist, ${count} ${count === 1 ? 'item' : 'items'}` : 'Open wishlist';
    }

    openCart(): void {
        this.cartService.openCart();
    }

    openWishlist(): void {
        this.wishlistService.openWishlist();
    }

    toggleMobileMenu(): void {
        this.mobileMenuService.toggle();
    }
}
