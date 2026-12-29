// The 2.x modules together, loaded by test/unit/prebundle.test.ts to read the Vite options they set.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/compat', '@druxt/core', '@druxt/schema', '@druxt/router', '@druxt/entity', '@druxt/views', '@druxt/menu', '@druxt/breadcrumb', '@druxt/blocks', '@druxt/site'],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
  },
})
