// @druxt/core with the session its server holds, against the test's stand-in Drupal.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/core'],
  routeRules: { '/ruled': { headers: { 'cache-control': 'public, max-age=60, no-transform' } } },
  druxt: {
    baseUrl: process.env.DRUXT_SIGNED_IN_BACKEND || 'http://127.0.0.1:9',
    proxy: { api: true },
    auth: { clientId: 'druxt-signed-in-test' },
  },
})
