// @druxt/entity with a schema filter that keeps the recipe's default display and the image media's default display,
// and so excludes the responsive_3x2 media display the recipe's image field renders its media in.
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: ['@druxt/router', '@druxt/entity'],
  druxt: {
    baseUrl: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888',
    schema: { filter: ['node--recipe--default--view', 'media--image--default--view'] },
  },
})
