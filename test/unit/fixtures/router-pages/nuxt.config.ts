// An app with a pages directory, which holds no page, and no `druxt.router.pages` of its own. Loaded by
// test/unit/router-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: 'https://drupal.test',
  },
})
