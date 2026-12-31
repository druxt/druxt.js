// @druxt/site alone, with no app directory: the whole site from one module, its default layout and Nuxt's default app
// rendering Umami's regions around the page.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/site'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    site: { name: 'Umami standalone' },
  },
})
