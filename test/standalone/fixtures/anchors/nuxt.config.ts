import { requireDruxtAnchors } from '@druxt/core/kit'

// @druxt/entity in production, with two modules that require Druxt's anchors: one listed before the Druxt modules, so
// before core reads the site's config, and one after.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [
    (_options, nuxt) => { requireDruxtAnchors(nuxt, { module: 'fixture-editor', reason: 'it finds the fields an editor edits' }) },
    '@druxt/router',
    '@druxt/entity',
    (_options, nuxt) => { requireDruxtAnchors(nuxt, { module: 'fixture-diff', reason: 'it marks the fields a revision changed' }) },
  ],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
  },
})
