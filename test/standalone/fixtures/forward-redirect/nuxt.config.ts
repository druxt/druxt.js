// @druxt/entity on the example backend through the test's front, which redirects some requests, with the visitor's
// Accept-Language forwarded on a server render.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_FORWARD_REDIRECT_BACKEND || 'http://127.0.0.1:9',
    forwardHeaders: ['accept-language'],
  },
})
