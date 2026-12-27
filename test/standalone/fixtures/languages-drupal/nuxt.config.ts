// @druxt/entity on the example backend, English at /en and Spanish at /es, with the visitor's Accept-Language
// forwarded on a server render.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    proxy: { api: true },
    forwardHeaders: ['accept-language'],
  },
})
