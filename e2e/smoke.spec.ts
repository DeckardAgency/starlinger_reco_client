import { expect, test } from '@playwright/test';
import { mockApi, TEST_PASSWORD, TEST_USER } from './support/mock-api';

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test.describe('login page', () => {
  test('renders the login form', async ({ page }) => {
    await page.goto('/login');

    await expect(page).toHaveTitle('Reco | Login');
    await expect(page.getByText('Log in to Reco Webshop')).toBeVisible();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reset password' })).toBeVisible();
  });

  test('asks for both fields before it calls the API', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Log in' }).click();

    await expect(page.getByText('Please enter both email and password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('rejects wrong credentials', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[name="username"]').fill(TEST_USER.email);
    await page.locator('input[name="password"]').fill('not-the-password');
    await page.getByRole('button', { name: 'Log in' }).click();

    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });
});

test('a signed-out visitor of a protected page lands on the login page', async ({ page }) => {
  await page.goto('/customer/shop/products');

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Log in to Reco Webshop')).toBeVisible();
});

test('a visitor without a session is simply not logged in: no token refresh and no logout request', async ({ page }) => {
  const api = await mockApi(page);

  await page.goto('/login');
  await expect(page.getByText('Log in to Reco Webshop')).toBeVisible();
  await expect.poll(() => api.sent('GET', '/api/me').length).toBeGreaterThan(0);

  expect(api.sent('POST', '/api/token/refresh')).toHaveLength(0);
  expect(api.sent('POST', '/api/logout')).toHaveLength(0);
});

test('signing in returns the visitor to the protected page that was asked for', async ({ page }) => {
  await page.goto('/customer/orders/archive');
  await expect(page).toHaveURL(/\/login$/);

  await page.locator('input[name="username"]').fill(TEST_USER.email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/\/customer\/orders\/archive$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible({ timeout: 30_000 });
});

test('signing in opens the dashboard with the user in the sidebar, and the shop is reachable', async ({ page }) => {
  await page.goto('/login');
  await page.locator('input[name="username"]').fill(TEST_USER.email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/\/customer\/dashboard$/);
  const sidebar = page.locator('app-sidebar');
  await expect(sidebar.getByText(`${TEST_USER.firstName} ${TEST_USER.lastName}`)).toBeVisible();

  await sidebar.getByRole('link', { name: 'All products' }).click();
  await expect(page).toHaveURL(/\/customer\/shop\/products$/);
  await expect(page.getByRole('heading', { name: 'All products' })).toBeVisible();
});
