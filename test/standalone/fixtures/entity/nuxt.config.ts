// @druxt/entity and nothing else: it must bring what it needs itself, the router included.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    // So a test can clear the schemas after it changes Drupal's displays.
    cache: { secret: 'standalone-secret' },
  },
})
