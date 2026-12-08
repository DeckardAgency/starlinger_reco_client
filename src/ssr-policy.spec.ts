import { routes } from './app/app.routes';
import { devRoutes } from './app/dev.routes';
import { MAX_SSR_PATH_LENGTH, SSR_SECTIONS, shouldRenderOnServer } from './ssr-policy';

describe('server rendering policy', () => {
  it('renders the app\'s own sections on the server', () => {
    for (const path of ['/', '/login', '/reset-password', '/shop', '/shop/products/42', '/customer/orders/17', '/customer-admin/users']) {
      expect(shouldRenderOnServer(path)).withContext(path).toBeTrue();
    }
  });

  it('does not render unknown or very long paths, which would only fill the engine\'s memory', () => {
    for (const path of ['/wp-admin', '/a1b2c3', '/.env', '/%61dmin', '/shop' + 'x'.repeat(10)]) {
      expect(shouldRenderOnServer(path)).withContext(path).toBeFalse();
    }
    expect(shouldRenderOnServer('/shop/' + 'a'.repeat(MAX_SSR_PATH_LENGTH))).toBeFalse();
  });

  it('knows every top-level route of the app, so a new section is not silently left to the client', () => {
    // Development-only routes (the component showcase) are not part of a deployed bundle.
    const devOnly = new Set(devRoutes.map(route => route.path));
    const topLevel = routes.map(route => route.path ?? '').filter(path => path !== '**' && !devOnly.has(path));

    for (const path of topLevel) {
      expect(SSR_SECTIONS.has(path.split('/')[0])).withContext(`route "${path}"`).toBeTrue();
    }
  });
});
