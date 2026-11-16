import { expect, test } from '@playwright/test';
import {
  mockApi,
  PRODUCT_BELT,
  PRODUCT_OUT_OF_STOCK,
  TEST_ADDRESSES,
  TEST_DELIVERY_TYPES,
  TEST_PAYMENT_TYPES,
  TEST_USER,
  USER_WITHOUT_DELIVERY_ADDRESS
} from './support/mock-api';
import {
  addToCart,
  addToCartButton,
  cartCount,
  detailPanel,
  goToCheckout,
  NAVIGATION_TIMEOUT,
  openShop,
  productCard,
  selectProduct,
  signIn,
  storedCart
} from './support/shop';

// The first visit of a lazy route makes the dev server compile it.
test.describe.configure({ timeout: 90_000 });

test.describe('shop', () => {
  test('adding a product from the list shows the cart count in the top bar', async ({ page }) => {
    await mockApi(page);
    await signIn(page);
    await openShop(page);

    await expect(productCard(page, PRODUCT_BELT)).toContainText(PRODUCT_BELT.name);
    await expect(productCard(page, PRODUCT_BELT)).toContainText('€ 100,00');
    await expect(cartCount(page)).toHaveCount(0);

    await addToCart(page, PRODUCT_BELT);

    await expect(page.getByText('Product added to cart.')).toBeVisible();
    await expect(cartCount(page)).toHaveText('1');

    // The count is the number of pieces, not of lines.
    await addToCartButton(page).click();
    await expect(cartCount(page)).toHaveText('2');
  });

  test('an out-of-stock product is marked "Currently not available" and cannot be added', async ({ page }) => {
    await mockApi(page);
    await signIn(page);
    await openShop(page);

    await expect(productCard(page, PRODUCT_OUT_OF_STOCK).getByText('Currently not available')).toBeVisible();
    await expect(productCard(page, PRODUCT_BELT).getByText('Currently not available')).toHaveCount(0);

    await selectProduct(page, PRODUCT_OUT_OF_STOCK);

    await expect(detailPanel(page).getByText('Currently not available')).toBeVisible();
    await expect(addToCartButton(page)).toBeDisabled();
    await expect(cartCount(page)).toHaveCount(0);
    expect(await storedCart(page)).toBeNull();
  });
});

test.describe('checkout', () => {
  test('is blocked with an explanation while the company has no delivery address', async ({ page }) => {
    const api = await mockApi(page, { user: USER_WITHOUT_DELIVERY_ADDRESS });
    await signIn(page, USER_WITHOUT_DELIVERY_ADDRESS);
    await openShop(page);
    await addToCart(page, PRODUCT_BELT);
    await expect(cartCount(page)).toHaveText('1');

    await goToCheckout(page);

    const checkout = page.locator('app-checkout');
    await expect(
      checkout.getByText(
        'Your company has no active delivery address yet. Please ask your administrator to add one before placing an order.'
      )
    ).toBeVisible();
    await expect(checkout.getByRole('button', { name: 'Place order' })).toBeDisabled();
    expect(api.sent('POST', '/api/v1/orders')).toHaveLength(0);
  });

  test('places the order and shows its number on the success page', async ({ page }) => {
    const api = await mockApi(page);
    await signIn(page);
    await openShop(page);

    await selectProduct(page, PRODUCT_BELT);
    await detailPanel(page).getByRole('button', { name: 'Increase quantity' }).click();
    await addToCartButton(page).click();
    await expect(cartCount(page)).toHaveText('2');

    await goToCheckout(page);

    const checkout = page.locator('app-checkout');
    await expect(checkout.getByText(PRODUCT_BELT.partNo)).toBeVisible();
    await expect(checkout.getByText('Warehouse Road 2, Linz, Austria')).toBeVisible();
    // 2 x 100,00 + 12,50 shipping + 20 % tax on the goods.
    await expect(checkout.getByText('Tax (20%)')).toBeVisible();
    await expect(checkout.getByText('€ 252,50')).toBeVisible();

    await checkout.getByRole('textbox').fill('PO-7781');
    const placeOrder = checkout.getByRole('button', { name: 'Place order' });
    await expect(placeOrder).toBeEnabled();
    await placeOrder.click();

    await expect(page).toHaveURL(/\/customer\/shop\/order-success\?/, { timeout: NAVIGATION_TIMEOUT });
    await expect(page.getByRole('heading', { name: 'Thank you for your order.' })).toBeVisible();
    await expect(page.getByText('Order number: ORD-TEST-501')).toBeVisible();
    await expect(page.getByRole('link', { name: 'View order' })).toHaveAttribute('href', '/customer/orders/501');

    const [billingAddress, shippingAddress] = TEST_ADDRESSES[TEST_USER.client.id];
    const orders = api.sent('POST', '/api/v1/orders');
    expect(orders).toHaveLength(1);
    expect(orders[0].headers['content-type']).toContain('application/ld+json');
    expect(orders[0].body).toEqual({
      customerReference: 'PO-7781',
      items: [{ product: `/api/v1/products/${PRODUCT_BELT.id}`, quantity: 2 }],
      isDraft: false,
      billingAddress: `${billingAddress.street}, ${billingAddress.city}, ${billingAddress.country.name}`,
      shippingAddress: `${shippingAddress.street}, ${shippingAddress.city}, ${shippingAddress.country.name}`,
      shippingAddressId: shippingAddress.id,
      paymentType: `/api/v1/payment_types/${TEST_PAYMENT_TYPES[0].id}`,
      deliveryType: `/api/v1/delivery_types/${TEST_DELIVERY_TYPES[0].id}`,
      onBehalfOfClient: null
    });

    // The ordered lines leave the cart.
    await expect(cartCount(page)).toHaveCount(0);
    expect(await storedCart(page)).toEqual([]);
  });
});
