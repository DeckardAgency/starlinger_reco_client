export const environment = {
  production: true,
  // Live host is grafit.net. Same values as environment.staging.ts, which is the
  // configuration the deploy scripts build with.
  apiBaseUrl: 'https://api-webshop.grafit.net', // API + asset URLs
  apiPath: '/api/v1', // for API endpoints
  serverUrl: 'https://webshop.grafit.net', // for server-side rendering
  useDummyAuth: false,
  useMocks: false
};
