// @druxt/menu with the router, against the backend as it is set up: the linkset endpoint off, so the menu reads
// through JSON:API Menu Items.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/menu'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    // The counting tests clear the held reads first, so each counts from a clean process.
    cache: { secret: 'standalone-secret' },
  },
})
