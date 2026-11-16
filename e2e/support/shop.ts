import { expect, Locator, Page } from '@playwright/test';
import { MockProduct, MockUser, TEST_PASSWORD, TEST_USER } from './mock-api';

/** localStorage keys the app keeps per session (see core/auth/session-storage-keys.ts). */
export const CART_STORAGE_KEY = 'cart_items';
export const IDLE_ACTIVITY_STORAGE_KEY = 'lastActivityAt';

/**
 * Time allowed for a navigation to a lazily loaded page. The dev server compiles a route
 * on its first visit, which can take far longer than the default assertion timeout.
 */
export const NAVIGATION_TIMEOUT = 30_000;

/** Signs in through the login form and waits for the dashboard. */
export async function signIn(page: Page, user: MockUser = TEST_USER): Promise<void> {
  await page.goto('/login');
  await page.locator('input[name="username"]').fill(user.email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/\/customer\/dashboard$/, { timeout: NAVIGATION_TIMEOUT });
  await expect(page.locator('app-sidebar').getByText(`${user.firstName} ${user.lastName}`)).toBeVisible();
}

/**
 * Opens the product list through the sidebar. Protected pages are reached by in-app
 * navigation only: a full page load would be rendered by the server, which has no session.
 */
export async function openShop(page: Page): Promise<void> {
  await page.locator('app-sidebar').getByRole('link', { name: 'All products' }).click();
  await expect(page).toHaveURL(/\/customer\/shop\/products$/, { timeout: NAVIGATION_TIMEOUT });
  await expect(page.getByRole('heading', { name: 'All products' })).toBeVisible({ timeout: NAVIGATION_TIMEOUT });
}

/** The card of a product in the shop list. */
export function productCard(page: Page, product: MockProduct): Locator {
  return page.getByRole('article').filter({ hasText: product.partNo });
}

/** The detail panel next to the list (desktop list view). */
export function detailPanel(page: Page): Locator {
  return page.locator('.product-detail');
}

/** Selects a product in the list and waits for its detail panel. */
export async function selectProduct(page: Page, product: MockProduct): Promise<void> {
  await productCard(page, product).click();
  await expect(detailPanel(page).getByRole('heading', { name: product.name })).toBeVisible();
}

export function addToCartButton(page: Page): Locator {
  return detailPanel(page).getByRole('button', { name: 'Add to Cart' });
}

/** Selects a product and adds it to the cart with the quantity the panel shows. */
export async function addToCart(page: Page, product: MockProduct): Promise<void> {
  await selectProduct(page, product);
  await addToCartButton(page).click();
}

/**
 * The item count on the cart button of the top bar. It is rendered only while the cart
 * holds something. The wishlist button uses the same badge, so it is scoped to the last
 * shop button of the bar (wishlist first, cart second).
 */
export function cartCount(page: Page): Locator {
  return cartButton(page).locator('.top-bar__cart-count');
}

/** The cart button of the top bar (it has no accessible name, so it is found by position). */
export function cartButton(page: Page): Locator {
  return page.locator('app-top-bar .top-bar__actions > button.top-bar__action-btn').nth(1);
}

/** Opens the cart sheet from the top bar and continues to the checkout page. */
export async function goToCheckout(page: Page): Promise<void> {
  await cartButton(page).click();
  // The cart sheet is a deferred chunk.
  const checkout = page.locator('app-cart').getByRole('button', { name: 'Checkout' });
  await expect(checkout).toBeVisible({ timeout: NAVIGATION_TIMEOUT });
  await checkout.click();
  await expect(page).toHaveURL(/\/customer\/shop\/checkout$/, { timeout: NAVIGATION_TIMEOUT });
}

/** Signs out through the user menu of the sidebar. */
export async function signOut(page: Page, user: MockUser = TEST_USER): Promise<void> {
  const sidebar = page.locator('app-sidebar');
  await sidebar.getByText(`${user.firstName} ${user.lastName}`).click();
  await sidebar.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: NAVIGATION_TIMEOUT });
}

/** The parsed cart as the app persists it, or null when the key does not exist. */
export async function storedCart(page: Page): Promise<unknown> {
  return page.evaluate(key => {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  }, CART_STORAGE_KEY);
}
