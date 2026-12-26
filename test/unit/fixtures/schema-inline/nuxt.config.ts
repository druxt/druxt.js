// The schema module with its options given inline, as a 1.x site lists a module. test/unit/schema-module.test.ts
// loads it.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/schema', { filter: ['node--page'] }]],
  druxt: {
    baseUrl: 'https://drupal.test',
    schema: { filter: ['node--article'], refresh: false },
  },
})
