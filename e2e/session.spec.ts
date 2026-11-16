import { expect, test } from '@playwright/test';
import { mockApi, PRODUCT_BELT, PRODUCT_BLADE, TEST_USER } from './support/mock-api';
import {
  addToCart,
  CART_STORAGE_KEY,
  cartButton,
  cartCount,
  IDLE_ACTIVITY_STORAGE_KEY,
  NAVIGATION_TIMEOUT,
  openShop,
  productCard,
  signIn,
  signOut,
  storedCart
} from './support/shop';

// The first visit of a lazy route makes the dev server compile it.
test.describe.configure({ timeout: 90_000 });

test('logout clears the cart, and the next login starts with an empty one', async ({ page }) => {
  const api = await mockApi(page);
  await signIn(page);
  await openShop(page);
  await addToCart(page, PRODUCT_BELT);
  await expect(cartCount(page)).toHaveText('1');
  expect(await storedCart(page)).toHaveLength(1);
  const logoutsBefore = api.sent('POST', '/api/logout').length;

  await signOut(page);

  await expect(page.getByText('Log in to Reco Webshop')).toBeVisible();
  await expect(page.locator('app-top-bar')).toHaveCount(0);
  await expect.poll(() => storedCart(page)).toBeNull();
  expect(api.sent('POST', '/api/logout')).toHaveLength(logoutsBefore + 1);

  await signIn(page);
  await openShop(page);

  await expect(productCard(page, PRODUCT_BELT)).toBeVisible();
  await expect(cartButton(page)).toBeVisible();
  await expect(cartCount(page)).toHaveCount(0);
  expect(await storedCart(page)).toBeNull();
});

test('a 401 that the token refresh cannot recover returns the user to the login page', async ({ page }) => {
  const api = await mockApi(page);
  await signIn(page);
  await openShop(page);
  await addToCart(page, PRODUCT_BELT);
  await expect(cartCount(page)).toHaveText('1');

  // The session ends on the server; the browser still believes it is signed in.
  api.expireSession();
  // Selecting a product loads its details, which is the request that answers 401.
  await productCard(page, PRODUCT_BLADE).click();

  await expect(page).toHaveURL(/\/login$/, { timeout: NAVIGATION_TIMEOUT });
  await expect(page.getByText('Log in to Reco Webshop')).toBeVisible();
  await expect(page.locator('app-top-bar')).toHaveCount(0);
  expect(api.sent('POST', '/api/token/refresh').length).toBeGreaterThan(0);
  // The cart of the ended session does not stay behind on the browser.
  await expect.poll(() => storedCart(page)).toBeNull();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('currentUser'))).toBeNull();
});

test('30 minutes without activity sign the user out and return to the login page', async ({ page }) => {
  await mockApi(page);
  // A controllable clock: the idle check runs on an interval and compares timestamps.
  await page.clock.install();
  await signIn(page);
  await openShop(page);
  await addToCart(page, PRODUCT_BELT);
  await expect(cartCount(page)).toHaveText('1');

  // Still inside the limit: nothing happens.
  await page.clock.fastForward('29:00');
  await expect(page).toHaveURL(/\/customer\/shop\/products$/);
  await expect(page.locator('app-sidebar').getByText(`${TEST_USER.firstName} ${TEST_USER.lastName}`)).toBeVisible();

  // Past the 30 minutes (plus one check interval).
  await page.clock.fastForward('01:30');

  await expect(page).toHaveURL(/\/login$/, { timeout: NAVIGATION_TIMEOUT });
  await expect(page.getByText('Log in to Reco Webshop')).toBeVisible();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), CART_STORAGE_KEY)).toBeNull();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), IDLE_ACTIVITY_STORAGE_KEY)).toBeNull();
});
