import { addComponent, addImports, createResolver, defineNuxtModule, resolvePath } from '@nuxt/kit'
import type { DruxtOptions } from '@druxt/core'
import { addDruxtDefaults, addPrebundle, corePrebundle, installWithSettings } from '@druxt/core/kit'
import type { DruxtBreadcrumbSettings } from './runtime/types'

/** The `druxt.breadcrumb` options in `nuxt.config`. */
export type DruxtBreadcrumbModuleOptions = Partial<DruxtBreadcrumbSettings>

/**
 * The Druxt breadcrumb Nuxt module.
 *
 * It works standalone, because it installs `@druxt/core` and `@druxt/router` itself. Settings are read from
 * `druxt.breadcrumb`. Options given inline, as `['@druxt/breadcrumb', { homeLabel: 'Start' }]` in the `modules` list, go
 * over them.
 *
 * A breadcrumb that reads a menu's trail, `<DruxtBreadcrumb menu="main" />`, needs `@druxt/menu` in the modules too.
 *
 * @see https://druxtjs.org/modules/breadcrumb
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/breadcrumb'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/breadcrumb',
  },

  async setup(inline, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    // The options are read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions & { breadcrumb?: DruxtBreadcrumbModuleOptions } }

    // Core is installed below, and it requires the `baseUrl`.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions

    // The defaults rank below Drupal's settings, so the site and Drupal can each change them.
    //
    // `homeLabel` has no default. Unset, the home crumb takes the menu's front page title, or else `Home`.
    addDruxtDefaults(nuxt, { breadcrumb: {} satisfies Partial<DruxtBreadcrumbSettings> })

    // Core's CommonJS browser dependencies. They are chained through this module, for an app that does not list core.
    await addPrebundle(nuxt, corePrebundle('@druxt/breadcrumb'))

    // The site's own options, once core has merged those of its own entry.
    const own = await installWithSettings<DruxtBreadcrumbModuleOptions>(nuxt, 'breadcrumb', inline, ['@druxt/core', '@druxt/router'])

    // The public config gets the site's own options only. It is set here because core may have read them already.
    const publicConfig = nuxt.options.runtimeConfig.public as Record<string, Record<string, unknown>>
    if (own) publicConfig.druxt!.breadcrumb = own
    else delete publicConfig.druxt!.breadcrumb

    // The component is registered sync, as core registers its own. A breadcrumb renders on every page, often above
    // the page's content.
    addComponent({ name: 'DruxtBreadcrumb', filePath: await resolvePath(resolve('./runtime/components/DruxtBreadcrumb')), global: 'sync' })

    const imports: Array<[string, string]> = [
      ['druxtBreadcrumbProps', './runtime/props'],
      ['useDruxtBreadcrumb', './runtime/composables'],
    ]
    for (const [name, file] of imports) {
      addImports({ name, from: await resolvePath(resolve(file)) })
    }
  },
})
