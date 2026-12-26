// The entity module with options given inline and under `druxt.entity`, where both set `query`.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/entity', { baseUrl: 'https://inline.test', query: { include: ['field_tags'] } }]],
  druxt: {
    baseUrl: 'https://drupal.test',
    entity: { query: { include: ['uid'] }, label: false },
  },
})
