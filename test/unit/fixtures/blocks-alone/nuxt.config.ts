// The blocks module alone, loaded by test/unit/blocks-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/blocks'],
  druxt: {
    baseUrl: 'https://drupal.test',
  },
})
