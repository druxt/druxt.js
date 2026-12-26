import { installModule } from 'nuxt/kit'

// The entity module first, then a module that installs the router module by name, so the router is not listed in `modules`.
// Loaded by test/unit/entity-module.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [
    '@druxt/entity',
    async () => { await installModule('@druxt/router') },
  ],
  druxt: {
    baseUrl: 'https://drupal.test',
    router: { wildcard: false },
  },
})
