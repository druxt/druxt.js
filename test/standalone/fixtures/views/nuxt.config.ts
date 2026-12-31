// @druxt/views alone, against the fake Drupal test/standalone/views.test.ts starts: three views placed on one page.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/views'],
  druxt: {
    baseUrl: process.env.DRUXT_VIEWS_URL || 'http://127.0.0.1:9',
  },
})
