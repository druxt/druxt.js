import { join } from 'path'
import DruxtEntityStorybook from './nuxtStorybook'

// @nuxt/components ignores a false isAsync on the directory.
const extendComponent = (component) => ({ ...component, isAsync: false })

/**
 * The Nuxt.js module function.
 *
 * - Adds dependant modules.
 * - Adds Nuxt plugin.
 * - Adds Nuxt Storybook integration.
 *
 * The module function should not be used directly, but rather installed via
 * your Nuxt configuration file.
 *
 * Options are set on the root level `druxt` Nuxt config object.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example @lang js
 * // `nuxt.config.js`
 * module.exports = {
 *   modules: [
 *     'druxt-entity'
 *   ],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * }
 *
 * @todo Document options.
 *
 * @param {object} moduleOptions - The Nuxt.js module options.
 * @property {object} options.druxt - DruxtJS root level options.
 * @property {string} options.druxt.baseUrl - Base URL of Drupal JSON:API backend.
 */
const DruxtEntityNuxtModule = async function (moduleOptions = {}) {
  // Set default options.
  const options = {
    baseUrl: moduleOptions.baseUrl,
    ...((this.options || {}).druxt || {}),
    entity: {
      query: {},
      ...((this.options || {}).druxt || {}).entity,
      ...moduleOptions,
      components: {
        fields: false,
        ...(((this.options || {}).druxt || {}).entity || {}).components,
        ...moduleOptions.components,
      },
    },
  }

  // Add dependant modules.
  await this.addModule(['druxt', options])
  await this.addModule(['druxt-schema', { baseUrl: options.baseUrl }])

  // Register components directories.
  this.nuxt.hook('components:dirs', (dirs) => {
    dirs.push({
      path: join(__dirname, 'components'),
      ignore: ['fields'],
      extendComponent,
    })
    if (options.entity.components.fields) {
      dirs.push({ path: join(__dirname, 'components/fields'), extendComponent })
    }
  })

  // Nuxt Storybook.
  this.nuxt.hook('storybook:config', async ({ stories }) => {
    await DruxtEntityStorybook.call(this, { stories })
  })
}

DruxtEntityNuxtModule.meta = require('../package.json')

export { DruxtEntityNuxtModule }
