// A server deployment whose browser has no use for Drupal's address: the JSON:API and the files go through the
// site's proxy, and nobody signs in. Its pages are written without the address.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    proxy: { api: true, files: true },
  },
})
