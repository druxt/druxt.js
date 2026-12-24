// @druxt/router and @druxt/entity under `nuxt dev`, with the development tools installed: the tab's icon route, and
// the server render's requests carried to the browser for the Requests panel.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
  },
})
