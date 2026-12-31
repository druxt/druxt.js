// The menu module with no options of its own and no proxy, loaded by test/unit/menu-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/menu'],
  druxt: {
    baseUrl: 'https://drupal.test',
  },
})
