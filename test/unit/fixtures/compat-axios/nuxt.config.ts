// @druxt/core, then @druxt/compat, loaded by test/unit/compat-axios.test.ts with a 1.x site's druxt.axios.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/core', '@druxt/compat'],
  druxt: {
    baseUrl: 'https://drupal.test',
  },
})
