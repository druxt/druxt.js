// An app that sets options of @druxt/router in its `modules` entry, and has no `druxt` block of its own. Loaded by
// test/unit/router-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/router', { baseUrl: 'https://entry.test', wildcard: false, middleware: false }]],
})
