// @druxt/router with the server cache keeping route lookups, and no `druxt.forwardHeaders`, against a Drupal that
// answers in the language each request asks for.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: process.env.DRUXT_FORWARD_BASE_URL || 'http://127.0.0.1:9',
    proxy: { api: true },
    cache: { content: true },
  },
})
