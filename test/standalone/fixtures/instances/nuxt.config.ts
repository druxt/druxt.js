// @druxt/router and @druxt/entity in production: a full entity with nested references, whose component instances a
// server plugin records, so a test can count them. Auth is on, for its lazy login component.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    // So DruxtAuthLogin is registered, and a test can check it stays out of the entry chunk.
    auth: { clientId: 'druxt-instances', login: false },
  },
})
