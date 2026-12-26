import { existsSync } from 'node:fs'
import { resolve as joinPath } from 'node:path'
import { addComponent, addImports, addPlugin, addRouteMiddleware, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { encodePrefix } from '@druxt/client'
import { getLanguages, optionLanguages } from '@druxt/core'
import { addDruxtDefaults, addDruxtDevtoolsPlugin, addDruxtProxy, addPrebundle, corePrebundle, installDruxtModule } from '@druxt/core/kit'
import type { DruxtOptions } from '@druxt/core'
import { catchAllPrefix, dropSitePages, routerPages } from './utils/pages'

/** The `druxt.router` options in nuxt.config. */
export interface DruxtRouterModuleOptions {
  /** Whether to keep the site's own page routes. It is on when the site has a pages directory. */
  pages: boolean

  /** Whether to add the wildcard routes that DruxtRouter renders. */
  wildcard: boolean

  /** Whether to run the `druxt-router` route middleware. `false` turns it off, as does any value that is set and falsy. */
  middleware?: boolean

  /**
   * Whether to emit the page's canonical link. `false` emits none. It is on by default.
   *
   * The link is built from `druxt.siteUrl`, or else from the request's origin.
   */
  canonical?: boolean
}

/**
 * The Druxt router Nuxt module.
 *
 * It adds a wildcard route that DruxtRouter renders. It also adds one route for each language that Drupal serves under
 * a prefix, with the language's langcode in the route meta.
 *
 * 1.x's page `middleware` option is a named route middleware here. The settings are read from `druxt.router`. An
 * option given inline in the `modules` entry is read as one of them, as on 1.x. Where both set an option, the
 * entry's is used. A `baseUrl` in the entry is Drupal's base URL, and is used only when `druxt.baseUrl` is not set.
 *
 * @example @lang js
 * // `nuxt.config.ts`
 * export default defineNuxtConfig({
 *   modules: ['@druxt/router'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 *
 * @example <caption>An option given inline</caption> @lang js
 * export default defineNuxtConfig({
 *   modules: [['@druxt/router', { wildcard: false }]],
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/router',
  },

  async setup(entry, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useLogger('druxt')

    // Nuxt types a module's config key as its options or false.
    nuxt.options.druxt = nuxt.options.druxt || {} as DruxtOptions
    const options = nuxt.options.druxt as DruxtOptions & { router: DruxtRouterModuleOptions }

    // The options given inline in the `modules` entry, as 1.x read them. A `baseUrl` there is Drupal's, and is used
    // only when `druxt.baseUrl` is not set.
    const { baseUrl, ...inline } = entry as Partial<DruxtRouterModuleOptions> & { baseUrl?: string }
    if (baseUrl && !options.baseUrl) options.baseUrl = baseUrl

    // `own` is the site's own options: `druxt.router`, and over it the entry's. At runtime the defaults rank below
    // Drupal's settings. For the build they are merged here.
    const set = options.router as Partial<DruxtRouterModuleOptions> | undefined
    const own = set || Object.keys(inline).length ? { ...set, ...inline } : undefined
    const defaults = { pages: existsSync(joinPath(nuxt.options.srcDir, nuxt.options.dir.pages)), wildcard: true }
    addDruxtDefaults(nuxt, { router: defaults })
    options.router = { ...defaults, ...own }

    // Core's CommonJS browser dependencies are chained through this module, for an app that does not list core.
    await addPrebundle(nuxt, corePrebundle('@druxt/router'))

    await installDruxtModule(nuxt, '@druxt/core')

    // Only the site's own options go into the public runtime config.
    const publicDruxt = nuxt.options.runtimeConfig.public.druxt as { router?: unknown }
    if (own) publicDruxt.router = own
    else delete publicDruxt.router

    // The browser reaches the Decoupled Router endpoint through core's proxy, which reads the base URL at request time.
    if (options.proxy?.api) addDruxtProxy(nuxt, '/router/translate-path')

    // The site's URL prefix for each langcode, for the front page's home path. It is read below, with the site's
    // languages. In a `nuxt prepare` it stays undefined, and a langcode then stands for its prefix.
    let prefixes: Record<string, string> | undefined
    const prefixTemplate = addTemplate({
      filename: 'druxt/router-prefixes.mjs',
      write: true,
      getContents: () => `export default ${prefixes ? JSON.stringify(prefixes) : 'undefined'}\n`,
    })
    nuxt.options.alias['#druxt/router-prefixes'] = prefixTemplate.dst
    addTypeTemplate({
      filename: 'types/druxt-router-prefixes.d.ts',
      getContents: () => [
        `declare module '#druxt/router-prefixes' {`,
        '  const prefixes: Record<string, string> | undefined',
        '  export default prefixes',
        '}',
        '',
      ].join('\n'),
    })

    addPlugin(await resolvePath(resolve('./runtime/plugins/router')))

    // The Route section in the development tools. It is added in development only.
    addDruxtDevtoolsPlugin(nuxt, await resolvePath(resolve('./runtime/plugins/devtools')))
    addRouteMiddleware({ name: 'druxt-router', path: await resolvePath(resolve('./runtime/middleware/router')) })

    // The component is registered sync, as core registers its own, because it renders on every routed page.
    addComponent({ name: 'DruxtRouter', filePath: await resolvePath(resolve('./runtime/components/DruxtRouter')), global: 'sync' })
    addImports({ name: 'druxtRouterProps', from: await resolvePath(resolve('./runtime/props')) })
    addImports({ name: 'druxtRouterEntityProps', from: await resolvePath(resolve('./runtime/props')) })
    addImports({ name: 'useDruxtRouter', from: await resolvePath(resolve('./runtime/composables')) })
    addImports({ name: 'useDruxtRouterEntity', from: await resolvePath(resolve('./runtime/composables')) })
    addImports({ name: 'useDruxtRouterStore', from: await resolvePath(resolve('./runtime/store')) })

    // Each language that Drupal serves under a prefix gets a route at its configured prefix, such as `/english` for
    // `en`. A site without the wildcard route gets none, and still needs the prefixes for its proxy and home paths.
    //
    // Core reads the languages first, and stops a production build that Drupal refused. So a failure that reaches this
    // read is one that core let pass: a Drupal that is away, or any failure in development. It warns once and goes on
    // with the languages `druxt.prefixes` names, as core does, or with none.
    let read = !nuxt.options._prepare
    const all = nuxt.options._prepare
      ? []
      : await getLanguages(options).catch((error: unknown) => {
          read = false
          const given = optionLanguages(options)
          const lost = given.length
            ? `the routes are built for those druxt.prefixes sets, ${given.map((language) => language.langcode).join(', ')},`
            : options.router.wildcard ? 'no language-prefixed routes are built: a path under a language\'s prefix is resolved by the wildcard route, with no language of its own,' : 'a path under a language\'s prefix is resolved with no language of its own'
          logger.warn(`The site's languages could not be read from Drupal at ${options.baseUrl}, so ${lost} until a restart reads them: ${(error as Error)?.message || error}`)
          return given
        })

    // A site with one language has no prefixes, so its front page is `/`. When Drupal was not read and the option
    // names no language, the map stays undefined, and a langcode stands for its prefix.
    if (read || all.length) prefixes = Object.fromEntries(all.map(({ langcode, prefix }) => [langcode, prefix]))
    const languages = all.filter((language) => language.prefix)
    // The router asks for a path under a language's prefix at that prefix, so the proxy answers there too. A request
    // percent-encodes a prefix such as `français`, so the path is proxied as written and as a request writes it.
    if (options.proxy?.api) {
      for (const prefix of new Set(languages.flatMap((language) => [language.prefix, encodePrefix(language.prefix)]))) addDruxtProxy(nuxt, `/${prefix}/router/translate-path`)
    }

    if (!options.router.wildcard) return

    // Vue Router is on only when a site has pages, and the wildcard needs it.
    nuxt.options.pages = true

    const file = await resolvePath(resolve('./runtime/pages/DruxtRouterPage'))
    const meta = { middleware: ['druxt-router'] }

    nuxt.hook('pages:extend', (pages) => {
      // 1.x dropped the site's page routes when it had no pages directory. Only the site's own pages are dropped. A
      // page that a module registered, such as core's sign-in and callback pages, stays.
      if (!options.router.pages) dropSitePages(pages, nuxt.options._layers.map((layer) => joinPath(layer.config.srcDir, layer.config.dir?.pages || 'pages')))

      // A site's catch-all page wins over the wildcard below for the paths it takes, and those paths lose the
      // wildcard's middleware. Each such page gets one warning line. A page that takes the paths under one of its own
      // is fine when that is meant.
      for (const page of pages) {
        const owned = catchAllPrefix(page.path)
        if (owned === undefined) continue
        const name = page.file || page.path
        if (owned === '') logger.warn(`Your page ${name} is a catch-all route, so it replaces the druxt-router wildcard route and its middleware: unresolved paths answer 200 and Drupal's redirects do not run. Remove it, or render DruxtRouter from a page at a specific path.`)
        else logger.warn(`Your page ${name} takes every path under ${owned}, so Druxt resolves none of them and Drupal's redirects there do not run. Nothing to do when that is intended.`)
      }

      pages.push(...routerPages(languages, file, meta))
    })
  },
})
