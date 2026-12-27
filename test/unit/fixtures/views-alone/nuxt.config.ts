// The views module with no options of its own, loaded by test/unit/views-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/views'],
  druxt: {
    baseUrl: 'https://drupal.test',
  },
})
