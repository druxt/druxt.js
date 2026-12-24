// @druxt/router with core's sign-in, and no pages directory: core's sign-in and callback pages are the only pages
// besides the router's own.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    auth: { clientId: 'druxt-router-auth-test', login: '/sign-in' },
  },
})
