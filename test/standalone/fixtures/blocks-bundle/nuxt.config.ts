// @druxt/blocks alone, built for production, for test/standalone/blocks-bundle.test.ts: no placement reaches the
// browser's bundle.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/blocks'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
  },
})
