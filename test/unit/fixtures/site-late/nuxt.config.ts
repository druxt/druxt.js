// The site module after a module that installs core first, loaded by test/unit/site-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/site'],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
  },
})
