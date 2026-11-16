import { expect, Page, test } from '@playwright/test';
import {
  AGENT_USER,
  CUSTOMER_PLASTICS,
  CUSTOMER_POLYMERS,
  mockApi,
  MockManagedClient,
  PRODUCT_BELT,
  PRODUCT_BLADE,
  TEST_ADDRESSES,
  TEST_DELIVERY_TYPES,
  TEST_PAYMENT_TYPES
} from './support/mock-api';
import {
  addToCart,
  addToCartButton,
  cartButton,
  cartCount,
  goToCheckout,
  NAVIGATION_TIMEOUT,
  openShop,
  productCard,
  selectProduct,
  signIn,
  storedCart
} from './support/shop';

/** Picks the customer to order for in the "Ordering for" dropdown of the shop. */
async function orderFor(page: Page, customer: MockManagedClient): Promise<void> {
  const select = page.locator('app-agent-client-select');
  await select.locator('.acs__trigger').click();
  await select.getByRole('button', { name: customer.name }).click();
  await expect(page.getByText(`Prices shown for ${customer.name}`)).toBeVisible();
}

// The first visit of a lazy route makes the dev server compile it.
test.describe.configure({ timeout: 90_000 });

test.describe('client agent', () => {
  test('cannot add to the cart before a customer is selected', async ({ page }) => {
    const api = await mockApi(page, { user: AGENT_USER });
    await signIn(page, AGENT_USER);
    await openShop(page);

    await expect(page.locator('app-top-bar').getByRole('link', { name: 'Select customer' })).toBeVisible();
    await addToCart(page, PRODUCT_BELT);

    await expect(page.getByText('Please select a customer before adding products to cart.')).toBeVisible();
    await expect(page.getByText('Product added to cart.')).toHaveCount(0);
    await expect(cartCount(page)).toHaveCount(0);
    expect(await storedCart(page)).toBeNull();
    // Without a selection the products are read for the agent's own company.
    const productReads = api.requests.filter(request => request.path.includes('/api/v1/products'));
    expect(productReads.length).toBeGreaterThan(0);
    expect(productReads.filter(request => request.query.has('forClient'))).toHaveLength(0);
  });

  test('shops for the customer picked on "My Customers": prices and cart lines belong to that customer', async ({ page }) => {
    const api = await mockApi(page, { user: AGENT_USER });
    await signIn(page, AGENT_USER);

    await page.locator('app-sidebar').getByRole('link', { name: 'My Customers' }).click();
    await expect(page.getByRole('heading', { name: 'My Customers' })).toBeVisible({ timeout: NAVIGATION_TIMEOUT });
    const customerCard = page.getByRole('article').filter({ hasText: CUSTOMER_PLASTICS.code });
    await expect(customerCard.getByRole('heading', { name: CUSTOMER_PLASTICS.name })).toBeVisible();

    const pricedList = page.waitForRequest(request => {
      const url = new URL(request.url());
      return url.pathname.endsWith('/api/v1/products') && url.searchParams.get('forClient') === String(CUSTOMER_PLASTICS.id);
    });
    await customerCard.getByRole('button', { name: 'Select & shop' }).click();
    await pricedList;

    await expect(page).toHaveURL(/\/customer\/shop\/products$/);
    await expect(page.getByText(`Prices shown for ${CUSTOMER_PLASTICS.name}`)).toBeVisible();
    await expect(
      page.locator('app-top-bar').getByRole('link', { name: `Ordering on behalf of ${CUSTOMER_PLASTICS.name}` })
    ).toBeVisible();
    // The customer's price (90,00), not the list price (100,00).
    await expect(productCard(page, PRODUCT_BELT)).toContainText('€ 90,00');

    await addToCart(page, PRODUCT_BELT);

    await expect(page.getByText('Product added to cart.')).toBeVisible();
    await expect(cartCount(page)).toHaveText('1');
    // The detail read of the selected product is priced for the customer as well.
    const detailReads = api.sent('GET', `/api/v1/products/${PRODUCT_BELT.id}`);
    expect(detailReads.length).toBeGreaterThan(0);
    expect(detailReads.every(request => request.query.get('forClient') === String(CUSTOMER_PLASTICS.id))).toBe(true);

    expect(await storedCart(page)).toEqual([
      expect.objectContaining({
        quantity: 1,
        clientId: CUSTOMER_PLASTICS.id,
        clientName: CUSTOMER_PLASTICS.name,
        clientCode: CUSTOMER_PLASTICS.code,
        product: expect.objectContaining({ id: PRODUCT_BELT.id, code: PRODUCT_BELT.partNo, price: 90 })
      })
    ]);

    await cartButton(page).click();
    const cart = page.locator('app-cart');
    await expect(cart.getByText(`Customer: ${CUSTOMER_PLASTICS.name}`)).toBeVisible();
    await expect(cart.getByText(PRODUCT_BELT.partNo)).toBeVisible();
  });

  test('checks out one order per customer and sees every order number', async ({ page }) => {
    const api = await mockApi(page, { user: AGENT_USER });
    await signIn(page, AGENT_USER);
    await openShop(page);

    await orderFor(page, CUSTOMER_PLASTICS);
    await addToCart(page, PRODUCT_BELT);
    await expect(cartCount(page)).toHaveText('1');

    await orderFor(page, CUSTOMER_POLYMERS);
    await expect(productCard(page, PRODUCT_BLADE)).toContainText('€ 36,00');
    await selectProduct(page, PRODUCT_BLADE);
    await addToCartButton(page).click();
    await expect(cartCount(page)).toHaveText('2');

    await goToCheckout(page);

    const checkout = page.locator('app-checkout');
    await expect(checkout.getByText(`Customer: ${CUSTOMER_PLASTICS.name}`)).toBeVisible();
    await expect(checkout.getByText(`Customer: ${CUSTOMER_POLYMERS.name}`)).toBeVisible();
    await expect(checkout.getByText('Dock Street 5, Wels, Austria')).toBeVisible();
    await expect(checkout.getByText('Harbour Street 7, Rotterdam, Netherlands')).toBeVisible();

    const placeOrder = checkout.getByRole('button', { name: 'Place order' });
    await expect(placeOrder).toBeEnabled();
    await placeOrder.click();

    await expect(page).toHaveURL(/\/customer\/shop\/order-success\?/, { timeout: NAVIGATION_TIMEOUT });
    await expect(page.getByRole('heading', { name: 'Thank you for your orders.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'ORD-TEST-501' })).toHaveAttribute('href', '/customer/orders/501');
    await expect(page.getByRole('link', { name: 'ORD-TEST-502' })).toHaveAttribute('href', '/customer/orders/502');
    await expect(page.getByText('Checkout reference: CHK-TEST-0001')).toBeVisible();

    const [plasticsBilling, plasticsDelivery] = TEST_ADDRESSES[CUSTOMER_PLASTICS.id];
    const [polymersBilling, polymersDelivery] = TEST_ADDRESSES[CUSTOMER_POLYMERS.id];
    const checkouts = api.sent('POST', '/api/v1/orders/checkout');
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0].body).toEqual({
      isDraft: false,
      customerReference: null,
      notes: null,
      paymentType: `/api/v1/payment_types/${TEST_PAYMENT_TYPES[0].id}`,
      deliveryType: `/api/v1/delivery_types/${TEST_DELIVERY_TYPES[0].id}`,
      groups: [
        {
          onBehalfOfClient: `/api/v1/clients/${CUSTOMER_PLASTICS.id}`,
          shippingAddressId: plasticsDelivery.id,
          billingAddressId: plasticsBilling.id,
          items: [{ product: `/api/v1/products/${PRODUCT_BELT.id}`, quantity: 1 }]
        },
        {
          onBehalfOfClient: `/api/v1/clients/${CUSTOMER_POLYMERS.id}`,
          shippingAddressId: polymersDelivery.id,
          billingAddressId: polymersBilling.id,
          items: [{ product: `/api/v1/products/${PRODUCT_BLADE.id}`, quantity: 1 }]
        }
      ]
    });
    // The single-order endpoint is not used by agents.
    expect(api.sent('POST', '/api/v1/orders')).toHaveLength(0);
    await expect(cartCount(page)).toHaveCount(0);
  });
});
