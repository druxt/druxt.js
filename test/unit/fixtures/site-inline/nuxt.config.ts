// The site module with its options given inline, as a 1.x site lists a module. test/unit/site-module.test.ts loads it.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/site', { baseUrl: 'https://drupal.test', layout: false, theme: 'olivero', regionsHidden: ['footer'] }]],
  druxt: {
    router: { wildcard: false },
    site: { theme: 'umami', regions: ['header', 'content', 'footer'] },
  },
})
