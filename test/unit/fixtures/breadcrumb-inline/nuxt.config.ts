// The breadcrumb module with its options given inline, as a 1.x site lists a module.
// test/unit/breadcrumb-module.test.ts loads it.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/breadcrumb', { baseUrl: 'https://drupal.test', homeLabel: 'Start' }]],
  druxt: {
    router: { wildcard: false },
  },
})
