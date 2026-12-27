// cspell:ignore Inicio (Spanish, in a home label)
// The breadcrumb module with its own options, loaded by test/unit/breadcrumb-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/breadcrumb'],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
    breadcrumb: { homeLabel: { en: 'Home', es: 'Inicio' } },
  },
})
