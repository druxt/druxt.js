import { existsSync } from 'fs'
import { join, resolve } from 'path'
import { DruxtClient, getLanguages } from 'druxt'

// @nuxt/components ignores a false isAsync on the directory.
const extendComponent = (component) => ({ ...component, isAsync: false })

/**
 * The Nuxt.js module function.
 *
 * - Extends the Vue router, adding the Druxt wildcard route.
 * - Adds the Druxt router plugin.
 * - Adds the Druxt router Vuex store.
 *
 * The module function should not be used directly, but rather installed via
 * your Nuxt configuration file.
 *
 * Options are set on the root level `druxt` Nuxt config object.
 *
 * A Nuxt module configures the Nuxt application, and is unrelated to a Drupal
 * module.
 *
 * @see https://druxtjs.org/modules/router
 * @see https://druxtjs.org/explanation/nuxt-for-drupal-developers
 *
 * @example @lang js
 * // `nuxt.config.js`
 * module.exports = {
 *   buildModules: ['druxt-router/nuxt'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * }
 *
 * @param {object} moduleOptions - The Nuxt.js module options.
 * @property {object} options.druxt - Druxt root level options.
 * @property {string} options.druxt.baseUrl - Base URL of the Drupal JSON:API backend.
 * @property {string} [options.druxt.endpoint=/jsonapi] - The Drupal JSON:API endpoint path.
 * @property {object} [options.druxt.axios] - Axios settings for the DruxtRouter client.
 * @property {boolean} [options.druxt.proxy.api] - Proxy JSON:API requests on the client side.
 * @property {string} [options.druxt.router.render] - Name of the component used to render the
 *   resolved route.
 */
const DruxtRouterNuxtModule = async function (moduleOptions = {}) {
  // Set default options.
  const options = {
    baseUrl: moduleOptions.baseUrl,
    ...((this.options || {}).druxt || {}),
    router: {
      pages: await existsSync(
        resolve(this.options.srcDir, this.options.dir.pages),
      ),
      wildcard: true,
      ...((this.options || {}).druxt || {}).router,
      ...moduleOptions,
    },
  }

  // Add dependant modules.
  await this.addModule(['druxt', options])

  // Register components directories.
  this.nuxt.hook('components:dirs', (dirs) => {
    dirs.push({ path: join(__dirname, '../dist/components'), extendComponent })
  })

  // Add Druxt router custom wildcard route.
  if (options.router.wildcard) {
    // Ignore page routes.
    if (!options.router.pages) {
      this.nuxt.hook(
        'build:before',
        () => (this.nuxt.options.build.createRoutes = () => []),
      )
    }

    // Add route template.
    this.addTemplate({
      src: resolve(__dirname, '../templates/component.js'),
      fileName: 'components/druxt-router.js',
      options,
    })

    // Each language's URL prefix, read from Drupal, with the ones in the
    // options over them.
    const druxt = new DruxtClient(options.baseUrl, {
      ...options,
      // Disable API Proxy, as Proxies aren't available at build.
      proxy: { ...(options.proxy || {}), api: false },
    })
    const languages = await getLanguages(druxt, {
      build: this.nuxt,
      endpoint: druxt.options.endpoint,
      prefixes: options.prefixes,
    })

    // Extend routes once every module is in. A module that rewrites the routes
    // there are when it runs, such as @nuxtjs/i18n, which adds a language
    // prefix to each, then can't rewrite Druxt's, whatever order the modules
    // are in.
    this.nuxt.hook('modules:done', () =>
      this.extendRoutes((routes) => {
        // Routes for each language under its prefix: its front page, and every
        // path below it. A language without a prefix, usually the default, is
        // served by the wildcard route. The prefix is a whole path segment, so
        // `/es-food` is not Spanish. Only a `*` keeps the slashes of a path
        // when Vue Router builds it again from the route's params, so the paths
        // below the prefix have their own route rather than an optional group.
        // A browser percent-encodes a prefix outside ASCII, and Vue Router
        // matches a path as it is written. Such a prefix gets its other
        // spellings as aliases, so `/français` and `/fran%C3%A7ais` are the
        // same route. A prefix is matched as the text it is, so a character Vue
        // Router reads as syntax, such as `:`, is escaped.
        const literal = (text) => text.replace(/[\\:*?+()]/g, '\\$&')
        languages
          .filter(({ prefix }) => prefix)
          .forEach(({ langcode, prefix }) => {
            let decoded = prefix
            try {
              decoded = decodeURIComponent(prefix)
            } catch {
              /* Not percent-encoded text, so it is used as written. */
            }
            const others = [...new Set([decoded, encodeURI(decoded)])].filter(
              (spelling) => spelling !== prefix,
            )
            for (const [name, suffix] of [
              [`druxt-router__${langcode}__home`, ''],
              [`druxt-router__${langcode}`, '/*'],
            ]) {
              routes.push({
                name,
                path: `/${literal(prefix)}${suffix}`,
                ...(others.length
                  ? {
                      alias: others.map(
                        (other) => `/${literal(other)}${suffix}`,
                      ),
                    }
                  : {}),
                component: resolve(
                  this.options.buildDir,
                  'components/druxt-router.js',
                ),
                chunkName: 'druxt-router',
                meta: { langcode },
              })
            }
          })

        // Add wildcard route.
        routes.push({
          name: 'druxt-router',
          path: '*',
          component: resolve(
            this.options.buildDir,
            'components/druxt-router.js',
          ),
          chunkName: 'druxt-router',
        })
      }),
    )
  }

  // Add plugin.
  this.addPlugin({
    src: resolve(__dirname, '../templates/plugin.js'),
    fileName: 'druxt-router.js',
    options,
  })

  // Add Vuex plugin.
  this.addPlugin({
    src: resolve(__dirname, '../templates/store.js'),
    fileName: 'store/druxt-router.js',
    options,
  })

  // Nuxt Storybook.
  this.nuxt.hook('storybook:config', async ({ stories }) => {
    this.addTemplate({
      src: resolve(__dirname, '../templates/druxt-router.stories.js'),
      fileName: 'stories/druxt-router.stories.js',
      options: {},
    })
    stories.push(
      resolve(this.options.buildDir, './stories/druxt-router.stories.js'),
    )
  })
}

DruxtRouterNuxtModule.meta = require('../package.json')

export default DruxtRouterNuxtModule
