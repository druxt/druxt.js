import consola from 'consola'
import { resolve } from 'path'

import { DruxtSchema } from './schema'
import { createSchemaRefresh } from './refresh'
import { parseLabelsPath, parseSchemaId } from './utils/hold'

/**
 * The Nuxt.js module function.
 *
 * - Adds the Schema plugin to Nuxt.js.
 * - Adds the Schema Vuex store to Nuxt.js.
 * - Builds the Schema data via the `builder:prepared` hook, and each language's
 *   translated field labels.
 * - With `druxt.schema.refresh`, regenerates schemas on the server after each
 *   cache clear, or on each request under `nuxt dev`.
 *
 * The module function should not be used directly, but rather installed via
 * your Nuxt.js configuration file.
 *
 * A Nuxt module configures the Nuxt application, and is unrelated to a Drupal
 * module.
 *
 * Options are set on the root level `druxt` Nuxt.js config object.
 *
 * @example @lang js
 * // `nuxt.config.js`
 * module.exports = {
 *   modules: [
 *     'druxt-schema'
 *   ],
 *   druxt: {
 *     baseUrl: 'https://example.com'
 *   }
 * }
 *
 * @todo Document options.
 *
 * @see {@link https://druxtjs.org/modules/schema|Schema module guide}
 * @see {@link https://druxtjs.org/explanation/nuxt-for-drupal-developers|Nuxt for Drupal developers}
 *
 * @param {object} moduleOptions - Nuxt.js module options object.
 */
const DruxtSchemaNuxtModule = function (moduleOptions = {}) {
  // Set default options.
  const options = {
    baseUrl: moduleOptions.baseUrl,
    ...((this.options || {}).druxt || {}),
    schema: {
      ...(((this.options || {}).druxt || {}).schema || {}),
      ...moduleOptions,
    },
  }

  // Add plugin.
  this.addPlugin({
    src: resolve(__dirname, '../templates/plugin.js'),
    fileName: 'druxt-schema.js',
    options,
  })

  // Enable Vuex Store.
  this.options.store = true

  // Add Vuex plugin.
  this.addPlugin({
    src: resolve(__dirname, '../templates/store.js'),
    fileName: 'store/druxt-schema.js',
    options,
  })

  if (options.schema.refresh) {
    // Schemas are generated with the same access the build uses. Under `nuxt
    // dev` there is no cache or clear, so each request regenerates.
    const { getSchema, getLabels, handler } = createSchemaRefresh(
      options.baseUrl,
      options,
      { hold: !this.options.dev },
    )
    this.addServerMiddleware({ path: '/_druxt/schema', handler })
    // Nuxt runs the server bundle in a new context under `nuxt dev`, sharing
    // process but not globalThis. Keyed by base URL, so apps for different
    // sites in one process never share a refresh. The plugin asks by the built
    // file's path: a schema ID, or `labels/<langcode>` for a language's labels.
    // A path that is neither resolves to null. The server render then uses the
    // built file for it.
    const refreshes =
      process[Symbol.for('druxt.schemaRefresh')] ||
      (process[Symbol.for('druxt.schemaRefresh')] = new Map())
    refreshes.set(options.baseUrl, (path) => {
      const langcode = parseLabelsPath(path)
      if (langcode) return getLabels(langcode)
      return parseSchemaId(path) ? getSchema(path) : Promise.resolve(null)
    })
  }

  // Generate schemas.
  this.nuxt.hook('builder:prepared', async () => {
    const druxtSchema = new DruxtSchema(options.baseUrl, {
      ...options,
      // Disable API Proxy, as Proxies aren't available at build.
      proxy: { ...(options.proxy || {}), api: false },
    })
    // The languages are read first, with the build's own read, so the schemas
    // are in the default language.
    const { schemas } = await druxtSchema.get({ build: this.nuxt })

    // Throw error if no schema files generated. The message gives both causes,
    // because Drupal only reports the displays it withheld when `jsonapi.debug`
    // is on.
    if (!Object.entries(schemas).length) {
      throw new Error(
        [
          'No Druxt Schema files generated.',
          ' The build did not find an enabled entity display to generate a schema from.',
          ' The site may have no content types yet, the `schema.filter` option may exclude them all, or Drupal may be withholding them from the build.',
          ' Grant the "access druxt resources" permission and check the resources listed at /admin/config/services/druxt.',
          ' To see what Drupal withheld, set `jsonapi.debug: true` under `parameters` in the services file of a development site, then rebuild its cache.',
        ].join('\n'),
      )
    }

    for (const name in schemas) {
      const schema = schemas[name]
      if (typeof schema === 'undefined') continue

      this.addTemplate({
        src: resolve(__dirname, '../templates/schema.json'),
        fileName: `schemas/${name}.json`,
        options: { schema },
      })
    }

    // The field labels each language translates, as the schemas are in the
    // default language.
    const labels = await druxtSchema.getAllLabels({ build: this.nuxt })
    for (const langcode in labels) {
      if (!Object.keys(labels[langcode]).length) continue

      this.addTemplate({
        src: resolve(__dirname, '../templates/schema.json'),
        fileName: `schemas/labels/${langcode}.json`,
        options: { schema: labels[langcode] },
      })
    }

    consola.success('Druxt schema files generated')
  })
}

DruxtSchemaNuxtModule.meta = require('../package.json')

export { DruxtSchemaNuxtModule }
