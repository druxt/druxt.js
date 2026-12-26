// A small Umami site on @druxt/entity. The module installs @druxt/core, @druxt/schema and @druxt/router itself.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',

  // @druxt/site plugs in here. It replaces this list, and brings the menu, blocks and views modules with it.
  modules: ['@druxt/entity'],

  css: ['~/assets/main.css'],

  druxt: {
    // The Drupal backend. `yarn dev:example` sets it to the mock it starts, or to your own Drupal.
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
  },
})
