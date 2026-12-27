// The views module with options where it is listed and in the `druxt` block, loaded by
// test/unit/views-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/views', { baseUrl: 'https://inline.test', route: false, query: { include: ['field_tags'] } }]],
  druxt: {
    baseUrl: 'https://drupal.test',
    views: {
      route: true,
      query: { include: ['uid'], bypassCache: true },
      pages: { '/articles': { viewId: 'articles' } },
    },
  },
})
