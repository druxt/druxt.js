import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// @druxt/router and @druxt/entity with the pages a static site would list: each page must get its own route data,
// and a redirect source, such as the front page's alias `/node`, must bring its target into the output. @druxt/menu
// renders one menu on every page, whose data Nuxt's shared prerender data hands from the first page to the others, and
// @druxt/breadcrumb and @druxt/blocks render a trail and a region, whose prerendered payloads must carry what a client
// navigation needs with no store. With
// `static.files`, the recipe's image is copied into the output and its URL stays on the site.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity', '@druxt/menu', '@druxt/breadcrumb', '@druxt/blocks'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    static: { files: true },
    // The source pinned to the one the recorded payloads were captured from, which every backend has: an automatic
    // detection reads the linkset when a test before this one left the endpoint on, and the keys change with it.
    menu: { source: 'jsonapi_menu_items' },
  },
  hooks: {
    // The pages Drupal lists reach this hook. They are recorded for the test, then cut to one, so the build stays small.
    'druxt:prerender'(routes) {
      const dir = fileURLToPath(new URL('./node_modules/.cache/', import.meta.url))
      mkdirSync(dir, { recursive: true })
      writeFileSync(`${dir}druxt-prerender-routes.json`, JSON.stringify([...routes]))
      routes.clear()
      routes.add('/es/recipes/borscht-con-costillas-de-cerdo')
    },
  },
  nitro: {
    prerender: {
      crawlLinks: false,
      routes: ['/', '/recipes/borscht-with-pork-ribs', '/en/recipes/fiery-chili-sauce', '/node'],
    },
  },
})
