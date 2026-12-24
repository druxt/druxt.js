// @druxt/entity with the server cache keeping content: a warm anonymous render asks Drupal for nothing, a signed-in
// render asks for everything, and an editor's save through the proxy reaches the next anonymous render.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    proxy: { api: true },
    cache: { content: true, secret: 'standalone-secret' },
    // The server reads the session's token cookie, so a signed-in render goes to Drupal as the editor.
    auth: { clientId: 'druxt-cache-test', scope: 'druxt_cache_test' },
  },
})
