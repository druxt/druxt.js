// The entity module with its options given inline, as 1.x took them, and no `druxt` block of the site's own.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/entity', { baseUrl: 'https://inline.test', query: { include: ['field_tags'] } }]],
})
