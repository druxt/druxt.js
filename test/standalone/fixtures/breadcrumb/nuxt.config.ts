// @druxt/breadcrumb alone, which installs the router: a page's trail from the decoupled router.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/breadcrumb'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
  },
})
