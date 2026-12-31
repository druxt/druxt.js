// @druxt/blocks with the entity, views, menu, breadcrumb and router modules its bundled wrappers hand off to, rendering Umami's
// regions.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity', '@druxt/views', '@druxt/menu', '@druxt/breadcrumb', '@druxt/blocks'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    // The counting tests clear the held reads first, so each counts from a clean process.
    cache: { secret: 'standalone-secret' },
  },
})
