// The menu module with its own options and the proxy on, loaded by test/unit/menu-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/menu'],
  druxt: {
    baseUrl: 'https://drupal.test',
    proxy: { api: true },
    menu: { source: 'linkset' },
  },
})
