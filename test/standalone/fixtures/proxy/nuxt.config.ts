// @druxt/router with the proxy and auth, built against one backend and served against another.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: process.env.DRUXT_PROXY_BUILD_URL || 'http://127.0.0.1:9',
    proxy: { api: true, files: true },
    auth: { clientId: 'druxt' },
  },
})
