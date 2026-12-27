// @druxt/menu with the router, against a backend with Drupal core's linkset endpoint on, which the test turns on and
// back off through Drush.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/menu'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    // The counting tests clear the held reads first, so each counts from a clean process.
    cache: { secret: 'standalone-secret' },
  },
})
