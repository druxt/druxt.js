// @druxt/core with options given in its `modules` entry and in the root `druxt` block, loaded by
// test/unit/core-module.test.ts. The two set some keys in common.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [
    ['@druxt/core', { endpoint: '/inline', proxy: { api: true, files: 'inline.test' }, headers: { 'X-Inline': 'yes', 'X-Both': 'inline' }, static: { routes: ['node--inline'] } }],
  ],
  druxt: {
    baseUrl: 'https://drupal.test',
    endpoint: '/root',
    proxy: { files: 'root.test' },
    headers: { 'X-Both': 'root' },
    static: { routes: ['node--root'] },
  },
})
