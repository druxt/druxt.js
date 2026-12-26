// @druxt/router and @druxt/entity: instances of one module with the same inputs, in one server render, and the
// entity module's held date formats, which a cache clear drops.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    cache: { secret: 'standalone-secret' },
  },
})
