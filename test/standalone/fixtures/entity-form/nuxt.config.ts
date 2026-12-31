// @druxt/entity's form, signed in through the browser's token, with the JSON:API behind the site's proxy.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    proxy: { api: true },
    auth: { clientId: 'druxt-test' },
    // No wildcard pages: the app renders the form itself.
    router: { wildcard: false },
  },
})
