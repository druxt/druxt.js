// The views module with two pages of its own, loaded by test/unit/views-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/views'],
  druxt: {
    baseUrl: 'https://drupal.test',
    views: {
      pages: {
        '/recipes/:tag?': { viewId: 'recipes', displayId: 'page_1', arguments: ['tag'] },
        '/articles': { viewId: 'articles', query: false },
      },
    },
  },
})
