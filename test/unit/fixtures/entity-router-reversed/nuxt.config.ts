// The entity module before the router module, loaded by test/unit/entity-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity', '@druxt/router'],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
  },
})
