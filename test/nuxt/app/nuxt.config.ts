import { display, displays, drupal, index, json } from '../../unit/fake-drupal'
import umamiBlocks from '../../unit/fixtures/blocks/placements.umami.en.json'

const query = (params: Record<string, string>) => new URLSearchParams(params).toString()

// The schema module reads Drupal's displays when the app is built, before any test runs, and the blocks module the
// themes with placements. Stubbed here so it finds one article display and the umami theme's placements, and
// test/nuxt/setup.ts replaces the stub per test.
// Deliberate, and kept for the whole build process: the schema template fetches at build time, before setup.ts can replace it.
globalThis.fetch = drupal({
  'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'block--block']),
  'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id': displays('view', [display('node', 'article', 'default', true)]),
  ['GET /jsonapi/entity_view_display/entity_view_display?' + query({ 'filter[drupal_internal__id]': 'node.article.default' })]: displays('view', [display('node', 'article', 'default', true)]),
  'GET /jsonapi/entity_form_display/entity_form_display?sort=drupal_internal__id': displays('form', []),
  ['GET /jsonapi/field_config/field_config?' + query({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [] },
  'GET /jsonapi/block/block': () => json(umamiBlocks),
}).fetch

// The component tests' app: @druxt/core, @druxt/schema, @druxt/router, @druxt/views, @druxt/menu, @druxt/breadcrumb and @druxt/blocks, against the fake Drupal in test/unit/fake-drupal.ts.
// `auth` registers DruxtAuthLogin as a global component and exposes the
// password grant, for test/nuxt/auth-login.test.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  // No app manifest: the test environment never builds one, so #app-manifest would point at a missing file in a fresh checkout.
  experimental: { appManifest: false },
  modules: ['@druxt/core', '@druxt/schema', '@druxt/router', '@druxt/views', '@druxt/menu', '@druxt/breadcrumb', '@druxt/blocks'],
  druxt: {
    baseUrl: 'https://drupal.test',
    auth: { clientId: 'druxt-test', passwordClientId: 'druxt-test-password' },
    // No wildcard pages: their route middleware would resolve every test's navigation against the fake Drupal.
    router: { wildcard: false },
  },
})
