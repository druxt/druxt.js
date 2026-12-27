// The 1.x druxt-site example on Nuxt 4, through @druxt/compat: its theme under components/druxt and its example
// pages are the 1.x files, untouched. What changed is this file, package.json and the Nuxt 2 route file names.
const baseUrl = process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888'

export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  srcDir: '.',
  app: {
    head: {
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  css: ['~/assets/css/main.css'],
  vite: {
    vue: {
      template: {
        transformAssetUrls: { includeAbsolute: false },
      },
    },
  },
  components: [{ path: '~/components', global: true }],
  // Compat in place of 1.x's druxt.compat, before the modules it shims.
  modules: ['@druxt/compat', '@druxt/site'],
  routeRules: {
    '/core/profiles/demo_umami/themes/umami/logo.svg': { proxy: `${baseUrl}/core/profiles/demo_umami/themes/umami/logo.svg` },
  },
  druxt: {
    baseUrl,
    entity: {
      components: { fields: false },
      query: {
        schema: true,
      },
    },
    menu: {},
    proxy: {
      api: true,
    },
    router: {},
    site: {
      theme: 'umami',
    },
    // 1.x set `views.query.bundleFilter` here, so a view's rows arrived with their ids alone and each entity read its
    // own fields. On 2.x a view puts each row in the Druxt store with the fields it arrives with, for the entity and
    // its fields to read, and the rows are left whole.
    views: {},
  },
})
