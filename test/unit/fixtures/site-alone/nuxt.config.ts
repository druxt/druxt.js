// The site module with no options of its own, loaded by test/unit/site-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/site'],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
  },
})
