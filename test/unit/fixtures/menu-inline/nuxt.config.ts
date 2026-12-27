// The menu module with its options given inline, as a 1.x site lists a module. test/unit/menu-module.test.ts loads it.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/menu', { baseUrl: 'https://drupal.test', source: 'linkset', toggleLabel: 'Open %title' }]],
  druxt: {
    menu: { source: 'jsonapi_menu_items', query: { requiredOnly: true } },
  },
})
