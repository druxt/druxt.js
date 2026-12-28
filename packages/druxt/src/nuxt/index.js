import chalk from 'chalk'
import { join, normalize, resolve } from 'path'
import { DruxtClient } from '../client'
import { getLanguages } from '../utils/languages'
import { cacheClearHandler } from './cacheClear'
import meta from '../../package.json'

// @nuxt/components ignores a false isAsync on the directory.
const extendComponent = (component) => ({ ...component, isAsync: false })

/**
 * Nuxt module function to install Druxt.
 *
 * @param {ModuleOptions} moduleOptions - DruxtJS module options.
 *
 * @example <caption>Nuxt configuration with module options</caption> @lang js
 * module.exports = {
 *   modules: [
 *     ['druxt', { baseUrl: 'https://api.umami.demo.druxtjs.org' }]
 *   ]
 * }
 *
 * @example <caption>Nuxt configuration with root level options</caption> @lang js
 * module.exports = {
 *   modules: [
 *     'druxt'
 *   ],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * }
 */
const DruxtNuxtModule = async function (moduleOptions = {}) {
  const options = {
    endpoint: '/jsonapi',
    ...moduleOptions,
    ...(this.options || {}).druxt,
  }

  // Share responses between server requests that carry no credentials, for as
  // long as Drupal allows, in production only.
  if (options.cache !== false) {
    options.cache = this.options.dev ? false : { ...options.cache }
  }

  // Let Drupal empty the process cache. The secret is taken out of the options,
  // which the plugins send to the browser. The handler takes the secret, so it
  // is registered as a function rather than by path like the template
  // middleware.
  const { secret, ...cache } = options.cache || {}
  if (options.cache) options.cache = cache
  if (options.cache && secret) {
    this.addServerMiddleware({
      path: '/_druxt/cache/clear',
      handler: cacheClearHandler(secret),
    })
  }

  // Normalize slashes.
  this.options.baseUrl = options.baseUrl = options.baseUrl.endsWith('/')
    ? options.baseUrl.slice(0, -1)
    : options.baseUrl
  this.options.endpoint = options.endpoint = options.endpoint.startsWith('/')
    ? options.endpoint
    : `/${options.endpoint}`

  const druxt = new DruxtClient(options.baseUrl, {
    ...options,
    // Disable API Proxy, as Proxies aren't available at build.
    proxy: { ...(options.proxy || {}), api: false },
  })

  // Each language's URL prefix, read from Drupal. The client requests each
  // language under the prefix Drupal serves it at: `/jsonapi` for a default
  // language without a prefix, rather than `/en/jsonapi`. The prefixes in the
  // options override the ones read, language by language, and are used alone
  // when Drupal can't be read.
  const given = options.prefixes || {}
  const languages = await getLanguages(druxt, {
    build: this.nuxt,
    endpoint: options.endpoint,
    prefixes: given,
  })
  if (languages.length)
    options.prefixes = Object.fromEntries(
      languages.map(({ langcode, prefix }) => [langcode, prefix]),
    )

  // The language of a request without a langcode. Drupal lets only the language
  // it falls back to have no prefix, so an empty prefix in the options names
  // it. Otherwise it is the one Drupal answers in.
  options.defaultLangcode =
    options.defaultLangcode ||
    Object.keys(given).find((langcode) => given[langcode] === '') ||
    (languages.find((o) => o.default) || {}).langcode
  if (!options.defaultLangcode) delete options.defaultLangcode

  // Nuxt proxy integration, when the API or the files proxy is enabled.
  if ((options.proxy || {}).api || (options.proxy || {}).files) {
    const proxies = {}

    // Drupal serves no WebSockets on these paths, and @nuxtjs/proxy forwards
    // them unless told not to. Listening for them lets one reset connection
    // stop the server. Each proxy says so itself, as @nuxtjs/axios can add the
    // module a second time with its own defaults.
    const proxy = { target: options.baseUrl, ws: false }

    // Enable proxying of the API endpoint.
    // This is primarily used to avoid CORS errors.
    if ((options.proxy || {}).api) {
      // Main API Endpoint.
      proxies[options.endpoint] = proxy

      // Each language's prefix, as written and as a request writes it. A
      // request percent-encodes a prefix such as `français`, and the proxy
      // compares the path without decoding it. A prefix already written
      // percent-encoded, or partly, is decoded first, so it isn't encoded
      // twice.
      const written = Object.values(options.prefixes || {}).filter(
        (prefix) => prefix,
      )
      const encoded = (prefix) => {
        try {
          return encodeURIComponent(decodeURIComponent(prefix))
        } catch {
          return encodeURIComponent(prefix)
        }
      }
      const prefixes = [
        ...new Set(
          written.reduce(
            (all, prefix) => [...all, prefix, encoded(prefix)],
            [],
          ),
        ),
      ]

      // The API endpoint under each language's prefix.
      for (const prefix of prefixes) {
        proxies[`/${prefix}${options.endpoint}`] = proxy
      }

      // Decoupled Router Endpoint, and under each language's prefix.
      proxies['/router/translate-path'] = proxy
      for (const prefix of prefixes) {
        proxies[`/${prefix}/router/translate-path`] = proxy
      }
    }

    // Enable proxying of the Drupal site files.
    if ((options.proxy || {}).files) {
      const filesPath =
        typeof options.proxy.files === 'string'
          ? options.proxy.files
          : 'default'
      proxies[`/sites/${filesPath}/files`] = proxy
    }

    // If there are existing proxy settings, merge in the appropriate format.
    if (this.options.proxy) {
      if (Array.isArray(this.options.proxy)) {
        this.options.proxy = [
          ...this.options.proxy,
          ...Object.keys(proxies).map((path) => [
            `${options.baseUrl}${path}`,
            { ws: false },
          ]),
        ]
      } else {
        this.options.proxy = {
          ...this.options.proxy,
          ...proxies,
        }
      }
    }
    // Otherwise just set the the required proxies.
    else {
      this.options.proxy = proxies
    }

    // Enable the Proxy module.
    this.addModule('@nuxtjs/proxy')
  }

  // Install the @nuxtjs/axios module.
  if (!options.axios) {
    this.options.axios = {
      baseURL: options.baseUrl,
      proxy: !!(options.proxy || {}).api,
      ...this.options.axios,
    }
    this.addModule('@nuxtjs/axios')
  }

  // Transpile axios: 1.0 to 1.13 publish an ESM main that vue-server-renderer
  // require()s, breaking SSR (#658).
  this.options.build = this.options.build || {}
  this.options.build.transpile = this.options.build.transpile || []
  if (!this.options.build.transpile.includes('axios')) {
    this.options.build.transpile.push('axios')
  }

  // Register components directories.
  this.nuxt.hook('components:dirs', (dirs) => {
    dirs.push({ path: join(__dirname, 'components'), extendComponent })
  })

  // Add plugin.
  this.addPlugin({
    src: resolve(__dirname, '../templates/plugin.js'),
    fileName: 'druxt.js',
    options,
  })

  // Make the $axios and $druxt plugins the first to load.
  const extendPlugins = this.options.extendPlugins
  this.options.extendPlugins = (plugins) => {
    // Run the user defined extendPlugins function if defined.
    plugins =
      typeof extendPlugins === 'function' ? extendPlugins(plugins) : plugins

    // Extract the $axios plugin.
    const axiosIndex = plugins.findIndex(
      ({ src }) => src === normalize(`${this.options.buildDir}/axios.js`),
    )
    const axiosPlugin = plugins[axiosIndex]
    plugins.splice(axiosIndex, 1)

    // Extract the $druxt plugin.
    const druxtIndex = plugins.findIndex(
      ({ src }) => src === normalize(`${this.options.buildDir}/druxt.js`),
    )
    const druxtPlugin = plugins[druxtIndex]
    plugins.splice(druxtIndex, 1)

    // Re-add the plugins.
    plugins = [axiosPlugin, druxtPlugin, ...plugins]

    return plugins
  }

  // Add Vuex plugin.
  this.addPlugin({
    src: resolve(__dirname, '../templates/store.js'),
    fileName: 'store/druxt.js',
    options,
  })

  // Enable Vuex Store.
  this.options.store = true

  // Enable components auto-discovery by default.
  this.options.components = this.options.components ?? true

  // Add CLI badge.
  this.options.cli.badgeMessages.push(
    `${chalk.blue.bold('Druxt')} @ v${meta.version}`,
  )
  this.options.cli.badgeMessages.push(
    `${chalk.bold('API:')} ${chalk.blue.underline(options.baseUrl + options.endpoint)}`,
  )

  // Development mode features.
  if (this.options.dev) {
    // Add the template stubber server middleware.
    this.addServerMiddleware({
      path: '/_druxt/template',
      handler: 'druxt/dist/server-middleware/template.mjs',
    })

    // Add the Vue devtools plugin.
    this.addPlugin({
      src: resolve(__dirname, '../dist/plugins/devtools.mjs'),
      fileName: 'druxt-devtools.js',
    })
  }

  // Nuxt Storybook.
  const self = this
  this.nuxt.hook('storybook:config', async ({ stories }) => {
    // Druxt README story.
    self.addTemplate({
      src: resolve(__dirname, '../templates/stories/README.stories.mdx'),
      fileName: 'stories/druxt-README.stories.mdx',
    })
    stories.push(
      resolve(self.options.buildDir, './stories/druxt-README.stories.mdx'),
    )

    // Druxt custom module story.
    self.addTemplate({
      src: resolve(__dirname, '../templates/stories/druxt-module.stories.mdx'),
      fileName: 'stories/druxt-module.stories.mdx',
    })
    stories.push(
      resolve(self.options.buildDir, './stories/druxt-module.stories.mdx'),
    )

    // DruxtDebug component story.
    self.addTemplate({
      src: resolve(__dirname, '../templates/stories/druxt-debug.stories.js'),
      fileName: 'stories/druxt-debug.stories.js',
    })
    stories.push(
      resolve(self.options.buildDir, './stories/druxt-debug.stories.js'),
    )
  })
}

export { DruxtNuxtModule }

/**
 * Module options object.
 *
 * @typedef {object} ModuleOptions
 * @property {string} baseUrl - The Base URL of the Drupal JSON:API backend.
 * @property {string} [endpoint=/jsonapi] - The JSON:API endpoint path.
 * @property {object} [prefixes] - URL prefixes to use over the ones read from Drupal at build, by langcode, such as
 *   `{ es: 'spanish' }`. A language it leaves out keeps the prefix Drupal
 *   serves it under.
 * @property {string} [defaultLangcode] - The langcode a request without one asks for, under its prefix. Read from
 *   `prefixes`, or from Drupal at build, when not set.
 * @property {object} [proxy] - Proxy settings object.
 * @property {boolean} [proxy.api] - Proxy the JSON:API.
 * @property {(boolean|string)} [proxy.files] - Proxy Drupal's site files directory. Provide String to specify multi-site path.
 * @property {(object|boolean)} [cache] - Server-side cache of the JSON:API index and menus, and with `cache.content` every other response, shared between
 *   requests that do not send an Authorization header, basic auth or a session
 *   cookie. Each response is kept for as long as Drupal's `Cache-Control`
 *   header allows, which is never on a site whose page cache max-age is 0. Off
 *   under `nuxt dev`. `false` turns it off.
 * @property {boolean} [cache.content=false] - Also keep entities, collections, views and route lookups, under the
 *   same rules. Pair it with a clear from Drupal, as content changes far more
 *   often than menus.
 * @property {number} [cache.maxSize=52428800] - Bytes of responses each cache area keeps, each counted with its URL and headers.
 *   Past it the least recently used go first, and a response larger than the
 *   limit is not kept.
 * @property {number} [cache.ttl] - Seconds a cached response may live at most. It shortens Drupal's lifetime,
 *   never extends it.
 * @property {string} [cache.secret] - Turns on `POST /_druxt/cache/clear`, which empties the cache when the
 *   `X-Druxt-Secret` header matches. It stays on the server and is never sent
 *   to the browser.
 * @property {string[]} [cache.vary] - Request headers that change Drupal's answer when its `Vary` header does not name them.
 * @property {string} [cache.sessionCookie=S?SESS[0-9a-f]+] - A pattern for the name of the backend's session
 *   cookie. A request with a matching cookie never uses the cache.
 *
 * @example @lang js
 * export default {
 *   modules: ['druxt'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org',
 *     endpoint: '/jsonapi',
 *     proxy: {
 *       api: true,
 *       files: 'default'
 *     }
 *   }
 * }
 */
