import { addComponent, addImports, addPlugin, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { getLanguagePrefixes, optionLanguages } from '@druxt/core'
import type { DruxtOptions } from '@druxt/core'
import { addDruxtDefaults, addDruxtProxy, addPrebundle, corePrebundle, installDruxtModule } from '@druxt/core/kit'
import type { DruxtMenuSettings } from './runtime/types'
import { DRUXT_MENU_TOGGLE_LABEL } from './runtime/utils/toggle'

/**
 * The `druxt.menu` options in `nuxt.config`.
 *
 * @example @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/menu'],
 *   druxt: { baseUrl: 'https://api.umami.demo.druxtjs.org', menu: { source: 'linkset' } },
 * })
 */
export type DruxtMenuModuleOptions = Partial<DruxtMenuSettings>

/**
 * The Druxt menu Nuxt module.
 *
 * It works standalone, because it installs `@druxt/core` itself. Settings are read from `druxt.menu`. Options given
 * inline, as `['@druxt/menu', { source: 'linkset' }]` in the `modules` list, go over them.
 *
 * With `druxt.proxy.api` set, it proxies Drupal's linkset endpoint, `/system/menu`, for the browser. The proxy is
 * added under each language prefix.
 *
 * @see https://druxtjs.org/modules/menu
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/menu'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/menu',
  },

  async setup(inline, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    // The options are read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions & { menu?: DruxtMenuModuleOptions } }

    // Core is installed below, and it requires the `baseUrl`.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions
    const options = nuxtOptions.druxt

    // Options given inline in the `modules` list go over those under `druxt.menu`, as in 1.x. An inline `baseUrl` is
    // the site's when `druxt` names none.
    const { baseUrl, ...given } = inline as DruxtMenuModuleOptions & { baseUrl?: string }
    if (baseUrl && !options.baseUrl) options.baseUrl = baseUrl
    if (Object.keys(given).length) options.menu = { ...options.menu, ...given }

    // 1.x chose its source with `jsonApiMenuItems`: JSON:API Menu Items, or with `false` menu link content. The option
    // names that source here, unless the site names one itself.
    if (options.menu && 'jsonApiMenuItems' in options.menu) {
      const { jsonApiMenuItems, ...rest } = options.menu as DruxtMenuModuleOptions & { jsonApiMenuItems?: unknown }
      const source = jsonApiMenuItems === false ? 'menu_link_content' : 'jsonapi_menu_items'
      useLogger('druxt').warn(rest.source
        ? '`druxt.menu.jsonApiMenuItems` is a 1.x option, and `druxt.menu.source` is read in its place. Remove it.'
        : `\`druxt.menu.jsonApiMenuItems\` is a 1.x option. The menus are read from the source it chose: set \`druxt.menu.source: '${source}'\` in its place.`)
      options.menu = { source, ...rest }
    }

    // The site's own options. The defaults rank below Drupal's settings, so the site and Drupal can each change them.
    const own = options.menu
    addDruxtDefaults(nuxt, { menu: { source: 'auto', query: {}, toggleLabel: DRUXT_MENU_TOGGLE_LABEL } satisfies DruxtMenuSettings })

    // Core's CommonJS browser dependencies. They are chained through this module, for an app that does not list core.
    await addPrebundle(nuxt, corePrebundle('@druxt/menu'))

    await installDruxtModule(nuxt, '@druxt/core')

    // The public config gets the site's own options only. It is set here because core may have read them already.
    const publicConfig = nuxt.options.runtimeConfig.public as Record<string, Record<string, unknown>>
    if (own) publicConfig.druxt!.menu = own
    else delete publicConfig.druxt!.menu

    // The linkset endpoint goes through core's proxy, for the browser. It is proxied unprefixed, and under each
    // language's prefix.
    if (options.proxy?.api) {
      // Core reads the languages first, and stops a production build that Drupal refused. A failure that reaches this
      // read is one core let pass, so it warns and goes on with the prefixes `druxt.prefixes` sets, as core does.
      const prefixes = nuxt.options._prepare
        ? []
        : await getLanguagePrefixes(options).catch((error: unknown) => {
            const given = optionLanguages(options).filter((language) => language.prefix).map((language) => `/${language.prefix}`)
            useLogger('druxt').warn(`The site's languages could not be read from Drupal at ${options.baseUrl}, so the linkset endpoint is proxied ${given.length ? `under the prefixes druxt.prefixes sets, ${given.join(', ')},` : 'with no language prefix'} until a restart reads them: ${(error as Error)?.message || error}`)
            return given
          })
      for (const prefix of ['', ...prefixes]) {
        addDruxtProxy(nuxt, `${prefix}/system/menu/**`)
      }
    }

    addPlugin(await resolvePath(resolve('./runtime/plugins/menu')))

    // The components are registered sync, as core registers its own. A menu renders a DruxtMenuItem for each link,
    // and each one would otherwise sit in an async wrapper instance.
    for (const name of ['DruxtMenu', 'DruxtMenuItem']) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/${name}`)), global: 'sync' })
    }

    const imports: Array<[string, string]> = [
      ['useDruxtMenuStore', './runtime/store'],
      ['druxtMenuProps', './runtime/props'],
      ['useDruxtMenu', './runtime/composables'],
    ]
    for (const [name, file] of imports) {
      addImports({ name, from: await resolvePath(resolve(file)) })
    }
  },
})
