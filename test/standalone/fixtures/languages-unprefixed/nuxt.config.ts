// @druxt/entity on the example backend, built while the test serves English, Drupal's default language, with no
// prefix and Spanish at /es. The site chooses Spanish as its default language.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    defaultLangcode: 'es',
  },
})
