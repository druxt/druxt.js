// @druxt/entity on the example backend, with Spanish chosen as the site's default language. Drupal's default is
// English, and each language has a prefix.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    defaultLangcode: 'es',
  },
})
