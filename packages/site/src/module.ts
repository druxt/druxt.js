import { existsSync } from 'node:fs'
import { resolve as resolveDir } from 'node:path'
import { addComponent, addImports, addLayout, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { createBuildClient, readBuildDecoupledSettings } from '@druxt/core'
import type { DruxtOptions } from '@druxt/core'
import { addDruxtDefaults, addPrebundle, corePrebundle, installDruxtModule } from '@druxt/core/kit'
import { readBlockIndex, servedIndex } from '@druxt/blocks/placements'
import { DRUXT_E11002, DRUXT_E11003 } from './runtime/errors'
import type { DruxtSiteModuleOptions, DruxtSiteSettings } from './runtime/types'

/** The Druxt modules a site is made of, installed in this order. */
export const DRUXT_SITE_MODULES: readonly string[] = ['@druxt/core', '@druxt/schema', '@druxt/router', '@druxt/entity', '@druxt/views', '@druxt/menu', '@druxt/breadcrumb', '@druxt/blocks']

/**
 * The path of the decoupled settings resource, below the JSON:API endpoint.
 *
 * Drupal's `decoupled_settings` module serves it.
 */
export const DECOUPLED_SETTINGS_RESOURCE = '/decoupled/settings'

/**
 * Gets the path of the decoupled settings resource, below the site's JSON:API endpoint.
 *
 * @param endpoint - The `druxt.endpoint` option. The default is `/jsonapi`.
 * @returns The path.
 */
export const decoupledSettingsPath = (endpoint = '/jsonapi'): string => `${endpoint.replace(/\/$/, '')}${DECOUPLED_SETTINGS_RESOURCE}`

type BuildClient = Awaited<ReturnType<typeof createBuildClient>>

/** Gets an error's message, or the error as a string when it has none. */
const messageOf = (error: unknown): string => (error as Error)?.message || String(error)

/**
 * Picks the theme `DruxtSite` renders when the site names none.
 *
 * It is the first theme of `druxt.blocks.themes` that has placements. Without one, it is the first theme with
 * placements by name, and the admin themes are not counted.
 *
 * A site with two themes names its own in `druxt.site.theme`, or orders `druxt.blocks.themes`.
 *
 * @param themes - The themes with placements, as the placements list them.
 * @param preferred - The `druxt.blocks.themes` option, in the site's order.
 * @returns The theme, or undefined when no theme has placements.
 */
export const defaultTheme = (themes: string[], preferred?: string[]): string | undefined =>
  preferred?.find((theme) => themes.includes(theme)) ?? themes[0]

/**
 * The Druxt site Nuxt module. It makes a decoupled Drupal site from one module.
 *
 * It does three things:
 *
 * - Installs `@druxt/core`, schema, router, entity, views, menu, breadcrumb and blocks.
 * - Turns the file proxy on.
 * - Adds a default layout of the theme's regions, when the site has no layouts.
 *
 * Its settings are read from `druxt.site`. Options given inline, as `['@druxt/site', { layout: false }]` in the
 * `modules` list, go over them.
 *
 * At build it asks Drupal for what the site wants. When something is missing, it falls back and logs a line:
 *
 * - The block placements give the default theme. It logs `DRUXT_E11002` when they cannot be read.
 * - The decoupled settings give the branding. It logs `DRUXT_E11003` when Drupal publishes none, or refuses the
 *   build's reader.
 *
 * Nothing stops the build.
 *
 * @see https://druxtjs.org/modules/site
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/site'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/site',
  },

  async setup(inline, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useLogger('druxt-site')

    // The options are read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions & { site?: DruxtSiteModuleOptions, blocks?: { themes?: string[] } } }

    // Core is installed below, and it requires the `baseUrl`.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions

    // Options given inline in the `modules` list go over those under `druxt.site`, as in 1.x. An inline `baseUrl` is
    // the site's when `druxt` names none.
    const { baseUrl, ...given } = inline as DruxtSiteModuleOptions & { baseUrl?: string }
    if (baseUrl && !nuxtOptions.druxt.baseUrl) nuxtOptions.druxt.baseUrl = baseUrl
    if (Object.keys(given).length) nuxtOptions.druxt.site = { ...nuxtOptions.druxt.site, ...given }

    // The file proxy is on, as 1.x's druxt-site had it. The site's files come through its own host, unless the site
    // sets `proxy.files` itself.
    nuxtOptions.druxt.proxy = { files: true, ...nuxtOptions.druxt.proxy }

    // The site's own options. `layout` is the module's option. The rest are settings, resolved below Drupal's.
    const { layout = true, ...own } = nuxtOptions.druxt.site || {}
    addDruxtDefaults(nuxt, { site: {} satisfies Partial<DruxtSiteSettings> })

    // Adds core's CommonJS browser dependencies to the prebundle. They are chained through this module, for an app
    // that lists only the site.
    await addPrebundle(nuxt, corePrebundle('@druxt/site'))

    for (const name of DRUXT_SITE_MODULES) {
      await installDruxtModule(nuxt, name)
    }

    // The public config gets the site's own options only, without `layout`. Core may have copied `druxt.site` there
    // already, so it is set again.
    const publicConfig = nuxt.options.runtimeConfig.public as Record<string, Record<string, unknown>>
    if (Object.keys(own).length) publicConfig.druxt!.site = own
    else delete publicConfig.druxt!.site

    // The build's checks: what Drupal has of what the site wants, each with its fallback. They are skipped in
    // `nuxt prepare`, which reads nothing from Drupal.
    if (!nuxt.options._prepare) {
      let client: BuildClient | undefined
      try {
        client = await createBuildClient(nuxtOptions.druxt)
      } catch (error) {
        logger.warn(`${DRUXT_E11002}: The build could not sign in to or reach Drupal, so DruxtSite has no default theme and the decoupled settings were not checked: ${messageOf(error)}`)
      }

      // The default theme, from the block placements, when the site names none.
      if (client && !own.theme) {
        try {
          const preferred = nuxtOptions.druxt.blocks?.themes
          const theme = defaultTheme(servedIndex(await readBlockIndex(client), preferred).themes, preferred)
          if (theme) addDruxtDefaults(nuxt, { site: { theme } })
          else logger.warn(`${DRUXT_E11002}: Drupal lists no block placements, so DruxtSite has no theme and renders the page alone. The site may place no blocks, or Drupal may be withholding them from the build. Set druxt.site.theme once the build can read them.`)
        } catch (error) {
          logger.warn(`${DRUXT_E11002}: The block placements could not be read, so DruxtSite has no default theme: ${messageOf(error)}. Set druxt.site.theme.`)
        }
      }

      // The decoupled settings: whether Drupal publishes them, and whether a module reads them.
      if (client) {
        const endpoint = (nuxtOptions.druxt as { endpoint?: string }).endpoint
        // Core reads them once for the build, and the site module asks core what it found.
        const published = (await readBuildDecoupledSettings(nuxtOptions.druxt, client)).status
        if (published === 'missing') {
          logger.warn(`${DRUXT_E11003}: Drupal publishes no decoupled settings (${decoupledSettingsPath(endpoint)}), so the site's name, slogan, logo and favicon come from druxt.site in nuxt.config, and the theme and regions from the block placements. The decoupled_settings Drupal module publishes them.`)
        } else if (published === 'unreachable') {
          logger.warn(`${DRUXT_E11003}: Drupal did not answer for the decoupled settings (${decoupledSettingsPath(endpoint)}), so the site falls back to druxt.site and the block placements for this build.`)
        } else if (published === 'refused') {
          logger.warn(`${DRUXT_E11003}: Drupal refused the build's reader the decoupled settings, so the site falls back to druxt.site and the block placements. Grant the build's role the "read decoupled settings" permission.`)
        }
      }
    }

    // The default layout renders the whole site from `DruxtSite`. It is added for a site with no layouts directory.
    if (layout && !existsSync(resolveDir(nuxt.options.srcDir, nuxt.options.dir.layouts))) {
      const component = await resolvePath(resolve('./runtime/components/DruxtSite'))
      addLayout({
        filename: 'druxt-site/layouts/default.ts',
        getContents: () => [
          "import { defineComponent, h } from 'vue'",
          `import DruxtSite from ${JSON.stringify(component)}`,
          '',
          '// The default layout: the whole site from DruxtSite. The page renders in the content region, through the main block.',
          "export default defineComponent({ name: 'DruxtSiteLayout', setup: () => () => h(DruxtSite) })",
          '',
        ].join('\n'),
      }, 'default')
    }

    // The component is registered as sync, as core registers its own. The site renders on every page, around the
    // page.
    addComponent({ name: 'DruxtSite', filePath: await resolvePath(resolve('./runtime/components/DruxtSite')), global: 'sync' })
    const imports: Array<[string, string]> = [
      ['druxtSiteProps', './runtime/props'],
      ['useDruxtSite', './runtime/composables'],
    ]
    for (const [name, file] of imports) {
      addImports({ name, from: await resolvePath(resolve(file)) })
    }
  },
})
