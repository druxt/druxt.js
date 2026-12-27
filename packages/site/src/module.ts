import { join, resolve } from 'path'
import DruxtSiteStorybook from './nuxtStorybook'

// @nuxt/components ignores a false isAsync on the directory.
const extendComponent = (component) => ({ ...component, isAsync: false })

/**
 * Nuxt module function to install Druxt Site.
 *
 * - Adds the DruxtSite component.
 * - Adds the core modules for DruxtJS Site.
 * - Adds default configuration for @nuxtjs/proxy.
 * - Enables Vuex store.
 *
 * A Nuxt module configures the Nuxt application, and is unrelated to a Drupal
 * module.
 *
 * @see {@link https://druxtjs.org/explanation/nuxt-for-drupal-developers|Nuxt for Drupal developers}
 *
 * @param {ModuleOptions} moduleOptions - The Nuxt.js module options.
 */
const DruxtSiteNuxtModule = async function (moduleOptions = {}) {
  // Set default options.
  const options = {
    baseUrl: moduleOptions.baseUrl,
    ...((this.options || {}).druxt || {}),
    proxy: {
      api: false,
      files: true,
      ...((this.options || {}).druxt || {}).proxy,
    },
    site: {
      layout: true,
      ...((this.options || {}).druxt || {}).site,
      ...moduleOptions,
    },
  }
  this.options.druxt = options

  // Register components directories.
  this.nuxt.hook('components:dirs', (dirs) => {
    dirs.push({ path: join(__dirname, 'components'), extendComponent })
  })

  // Add Druxt modules.
  const druxtModules = [
    'druxt',
    'druxt-blocks',
    'druxt-breadcrumb',
    'druxt-entity',
    'druxt-menu',
    'druxt-router/nuxt',
    'druxt-schema',
    'druxt-views',
  ]
  for (const module of druxtModules) {
    await this.addModule(module)
  }

  // Add default layout. fs is loaded at call time via the Nuxt resolver, so
  // client bundles never see it (#545).
  const { existsSync } = this.nuxt.resolver.requireModule('fs')
  if (
    !(await existsSync(
      resolve(this.options.srcDir, this.options.dir.layouts),
    )) &&
    options.site.layout
  ) {
    this.addLayout(resolve(__dirname, './layouts/default.vue'), 'default')
  }

  // Nuxt Storybook.
  this.nuxt.hook('storybook:config', async ({ stories }) => {
    await DruxtSiteStorybook.call(this, { options, stories })
  })
}

DruxtSiteNuxtModule.meta = require('../package.json')

export { DruxtSiteNuxtModule }

/**
 * Module options object.
 *
 * @typedef {object} ModuleOptions
 * @see {@link ./typedefs/moduleOptions|ModuleOptions}
 */
