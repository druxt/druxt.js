// The blocks module with its options given inline, as a 1.x site lists a module. test/unit/blocks-module.test.ts
// loads it.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/blocks', { baseUrl: 'https://drupal.test', query: { fields: ['langcode'] }, visibility: { unknown: 'show' } }]],
  druxt: {
    blocks: { query: { fields: ['provider'] }, themes: ['umami'] },
  },
})
