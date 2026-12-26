// The entity module alone, loaded by test/unit/entity-module.test.ts to read what it registers.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: 'https://drupal.test',
    entity: { query: { include: ['uid'] } },
  },
})
