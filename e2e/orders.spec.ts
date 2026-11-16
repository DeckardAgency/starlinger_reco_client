import { expect, test } from '@playwright/test';
import { mockApi, mockOrders } from './support/mock-api';
import { NAVIGATION_TIMEOUT, signIn } from './support/shop';

// The first visit of a lazy route makes the dev server compile it.
test.describe.configure({ timeout: 90_000 });

test('the order list loads every page of the API and pages through the orders', async ({ page }) => {
  // 130 orders: two API pages of at most 100, five list pages of 30.
  const api = await mockApi(page, { orders: mockOrders(130) });
  await signIn(page);

  await page.locator('app-sidebar').getByRole('link', { name: 'All orders' }).click();
  await expect(page).toHaveURL(/\/customer\/orders$/, { timeout: NAVIGATION_TIMEOUT });

  await expect(page.getByText('Showing 1 to 30 from 130 results')).toBeVisible({ timeout: NAVIGATION_TIMEOUT });
  const rows = page.locator('tbody tr.data-table__row');
  await expect(rows).toHaveCount(30);
  // Latest first.
  await expect(rows.first()).toContainText('ORD-0130');

  const listRequests = api.sent('GET', '/api/v1/orders').filter(request => request.query.has('page'));
  expect(listRequests.map(request => request.query.get('page'))).toEqual(['1', '2']);
  expect(listRequests.every(request => request.query.get('itemsPerPage') === '100')).toBe(true);
  expect(listRequests.every(request => request.query.get('isDraft') === 'false')).toBe(true);

  await page.getByRole('navigation', { name: 'Pagination' }).getByRole('button', { name: '5', exact: true }).click();

  await expect(page.getByText('Showing 121 to 130 from 130 results')).toBeVisible();
  await expect(rows).toHaveCount(10);
  await expect(rows.last()).toContainText('ORD-0001');
});
