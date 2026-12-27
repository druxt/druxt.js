// The site module with its own options, loaded by test/unit/site-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/site'],
  druxt: {
    baseUrl: 'https://drupal.test',
    proxy: { files: false },
    router: { wildcard: false },
    site: { layout: false, theme: 'umami', regions: ['header', 'content', 'footer'], regionsHidden: ['footer'] },
  },
})
