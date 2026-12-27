// @druxt/router with the server cache keeping route lookups, `cache.vary: ['Accept-Language']` as a 0.26.0 site set
// it, and no `druxt.forwardHeaders`, against a Drupal that answers in the language each request asks for.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: process.env.DRUXT_FORWARD_BASE_URL || 'http://127.0.0.1:9',
    proxy: { api: true },
    cache: { content: true, vary: ['Accept-Language'] },
  },
})
