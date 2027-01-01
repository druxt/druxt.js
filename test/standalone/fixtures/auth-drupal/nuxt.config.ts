// @druxt/core with each sign-in a Drupal session takes part in, against the example backend through the test's front,
// which records each request and passes it on.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/core'],
  druxt: {
    baseUrl: process.env.DRUXT_AUTH_DRUPAL_BACKEND || 'http://127.0.0.1:9',
    proxy: { api: true },
    auth: {
      clientId: process.env.DRUXT_AUTH_DRUPAL_CLIENT || 'druxt-auth-drupal-test',
      scope: process.env.DRUXT_AUTH_DRUPAL_SCOPE || 'druxt_auth_drupal_test',
      password: true,
      passwordSession: true,
      passwordReset: true,
      credentials: true,
      sessionProxy: true,
    },
  },
})
