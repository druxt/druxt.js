// An app that sets the options of @druxt/core in its `modules` entry, with @druxt/router after it, and has no `druxt`
// block of its own. Loaded by test/unit/router-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [['@druxt/core', { baseUrl: 'https://inline.test', prefixes: { en: '', es: 'spanish' } }], '@druxt/router'],
})
