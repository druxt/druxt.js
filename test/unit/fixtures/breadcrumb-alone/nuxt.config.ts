// The breadcrumb module with no options of its own, loaded by test/unit/breadcrumb-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/breadcrumb'],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
  },
})
