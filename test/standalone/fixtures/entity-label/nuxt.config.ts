// @druxt/entity with the page title turned off in nuxt.config, as a site with a page title block sets it.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    entity: { label: false },
  },
})
