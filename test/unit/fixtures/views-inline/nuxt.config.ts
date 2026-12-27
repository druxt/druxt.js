// The views module with its options given where it is listed, and no `druxt` block, loaded by
// test/unit/views-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/views', { baseUrl: 'https://inline.test', route: false, query: { include: ['field_tags'] } }]],
})
