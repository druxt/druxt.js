// @druxt/core with one Consumer for both sign-ins: a password sign-in through the site's token route, and Drupal's own
// sign-in. There is no proxy, so the browser holds the tokens. Its Drupal is the test's stand-in.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/core'],
  druxt: {
    baseUrl: process.env.DRUXT_AUTH_CODE_BACKEND || 'http://127.0.0.1:9',
    auth: { clientId: 'druxt-auth-code-test', password: true, scope: 'editor' },
  },
})
