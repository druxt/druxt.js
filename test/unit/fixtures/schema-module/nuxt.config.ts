// The schema module alone, loaded by test/unit/schema-module.test.ts to run its schema template.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/schema'],
  druxt: {
    baseUrl: 'https://drupal.test',
  },
})
