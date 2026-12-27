import { addComponent, addImports, addPlugin, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { getLanguages, optionLanguages } from '@druxt/core'
import { addDruxtDefaults, addPrebundle, corePrebundle, installDruxtModule } from '@druxt/core/kit'
import type { DruxtOptions } from '@druxt/core'
import type { DruxtViewPage } from './runtime/types'
import { viewPageRoutes } from './utils/pages'

/** The `druxt.views` options in `nuxt.config`. */
export interface DruxtViewsModuleOptions {
  /**
   * Route patterns that render a view.
   *
   * It is empty by default, so the pages are opt-in. A pattern names the view and the display. It also names which
   * path parameters feed the view's arguments, and whether its filters, sort and page are kept in the URL's query.
   *
   * The routes are built from `nuxt.config`. A page Drupal's settings add is not routed.
   */
  pages?: Record<string, DruxtViewPage>
  /**
   * Whether a view placed on a page keeps its exposed filters, its sort and its page in the URL's query.
   *
   * It is on by default, as on 1.x. `false` turns it off for every view, and a view's own `route` setting turns it
   * off for that view. A view page keeps its state in the URL by its own `query` option.
   */
  route?: boolean
}

/**
 * The Druxt views Nuxt module.
 *
 * It adds the `druxtViews` store and the components a Drupal View needs on the frontend. It installs `@druxt/core`
 * when the app has not. Settings are read from `druxt.views`, and from the options given where the module is listed,
 * which take precedence.
 *
 * @example @lang js
 * // `nuxt.config.ts`
 * export default defineNuxtConfig({
 *   modules: ['@druxt/views'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/views',
  },

  async setup(inline, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    // Nuxt types a module's config key as its options or `false`.
    nuxt.options.druxt = nuxt.options.druxt || {} as DruxtOptions
    const options = nuxt.options.druxt as DruxtOptions & { views: DruxtViewsModuleOptions }

    // Options given where the module is listed, as `['@druxt/views', { route: false }]`. As on 1.x, each takes
    // precedence over the same key of `druxt.views`. A `baseUrl` among them is used when `druxt.baseUrl` is not set.
    const { baseUrl, ...given } = (inline || {}) as Partial<DruxtViewsModuleOptions> & { baseUrl?: string }
    if (baseUrl && !options.baseUrl) options.baseUrl = baseUrl

    // The site's own options. At runtime the defaults rank below Drupal's settings. Here they are merged for the build.
    const own = options.views || Object.keys(given).length ? { ...options.views, ...given } as Partial<DruxtViewsModuleOptions> : undefined
    const defaults = { pages: {} }
    addDruxtDefaults(nuxt, { views: defaults })
    options.views = { ...defaults, ...own }

    // Core's CommonJS browser dependencies. They are chained through this module, for an app that does not list core.
    await addPrebundle(nuxt, corePrebundle('@druxt/views'))

    await installDruxtModule(nuxt, '@druxt/core')

    // The public config gets the site's own options only. The cast is the schema module's: Nuxt's inferred type for
    // the public `druxt` object does not carry a key that a module adds.
    const publicDruxt = nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
    if (own) publicDruxt.views = own
    else delete publicDruxt.views

    // The pages of `druxt.views.pages`: one route for each pattern, and one under each language's prefix.
    const pages = own?.pages || {}
    if (Object.keys(pages).length) {
      const file = await resolvePath(resolve('./runtime/pages/DruxtViewPage'))
      // Core reads the languages first, and stops a production build that Drupal refused. A failure that reaches this
      // read is one core let pass, so it warns and goes on with the languages `druxt.prefixes` sets, as core does.
      const languages = nuxt.options._prepare
        ? []
        : await getLanguages(options).catch((error: unknown) => {
            const given = optionLanguages(options)
            useLogger('druxt').warn(`The site's languages could not be read from Drupal at ${options.baseUrl}, so the view pages are routed ${given.some((language) => language.prefix) ? 'under the prefixes druxt.prefixes sets' : 'with no language prefix'} until a restart reads them: ${(error as Error)?.message || error}`)
            return given
          })
      const routes = viewPageRoutes(pages, languages, file)
      // Vue Router is on only when a site has pages, and these routes need it.
      nuxt.options.pages = true
      nuxt.hook('pages:extend', (list) => {
        list.push(...routes)
      })
    }

    addPlugin(await resolvePath(resolve('./runtime/plugins/views')))
    // Registered sync, as core's components are and as 1.x registered them. A view on a page is then the component
    // itself, with no async wrapper around it that loads its chunk at hydration.
    addComponent({ name: 'DruxtView', filePath: await resolvePath(resolve('./runtime/components/DruxtView')), global: 'sync' })
    // The Views page route wrapper, which DruxtRouter resolves by name. Its priority is below the site's own, so a
    // site's DruxtRouterView component replaces it.
    addComponent({ name: 'DruxtRouterView', filePath: await resolvePath(resolve('./runtime/components/DruxtRouterView')), global: 'sync', priority: -1 })
    // The default controls of a view's exposed state, for a wrapper that places them itself.
    for (const name of ['DruxtViewFilters', 'DruxtViewSorts', 'DruxtViewPager']) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/${name}`)) })
    }
    addImports({ name: 'druxtViewProps', from: await resolvePath(resolve('./runtime/props')) })
  },
})
