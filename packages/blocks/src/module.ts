// cspell:ignore adminimal (a contributed admin theme)
import { addComponent, addImports, addServerHandler, addServerPlugin, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { createBuildClient } from '@druxt/core'
import type { DruxtOptions } from '@druxt/core'
import { addDruxtDefaults, addPrebundle, corePrebundle, DRUXT_API_BASE, installDruxtModule } from '@druxt/core/kit'
import { DRUXT_E08001 } from './runtime/errors'
import { readBlockIndex, servedIndex } from './runtime/server/placements'
import type { DruxtBlockIndex } from './runtime/server/placements'
import type { DruxtBlocksSettings } from './runtime/types'

/** `druxt.blocks` in `nuxt.config`: the settings, and the module's own options. */
export type DruxtBlocksModuleOptions = Partial<DruxtBlocksSettings> & {
  /**
   * The themes whose placements the server serves, such as `['umami']`.
   *
   * When it is not set, the server serves every theme Drupal places blocks in, except the admin themes. Those are
   * the admin themes Drupal ships or sites commonly use: `claro`, `default_admin`, `seven`, `gin` and
   * `adminimal_theme`.
   */
  themes?: string[]
}

/** The names of the bundled block wrappers. Each is a file in `runtime/components/blocks`. */
export const DRUXT_BLOCK_DEFAULTS: readonly string[] = [
  'DruxtBlockBlockContent',
  'DruxtBlockPageTitleBlock',
  'DruxtBlockSystemMainBlock',
  'DruxtBlockSystemPoweredByBlock',
  'DruxtBlockSystemMenuBlock',
  'DruxtBlockSystemBreadcrumbBlock',
  'DruxtBlockViewsBlock',
  'DruxtBlockSystemBrandingBlock',
  'DruxtBlockLanguageBlock',
  'DruxtBlockHelpBlock',
  'DruxtBlockLocalActionsBlock',
  'DruxtBlockLocalTasksBlock',
  'DruxtBlockSystemMessagesBlock',
]

/**
 * The import that holds what the build learned about the placements.
 *
 * Only the server can import it. The browser's bundle cannot.
 */
const BLOCKS_IMPORT = '#druxt/blocks'

/**
 * The Druxt blocks Nuxt module.
 *
 * It works standalone, because it installs `@druxt/core` itself. Its settings are read from `druxt.blocks`. Options
 * given inline, as `['@druxt/blocks', { themes: ['umami'] }]` in the `modules` list, go over them.
 *
 * At build, it reads which themes have block placements. It reads through the build's client, which signs in with
 * `druxt.build.auth` when that is set. A read that Drupal refuses stops the build with `DRUXT_E08001`.
 *
 * At runtime, the server reads each theme's placements once for each language. It holds them until
 * `/api/_druxt/cache/clear`, and serves them to the browser at `/api/_druxt/blocks/<theme>/<lang>`.
 *
 * @see https://druxtjs.org/modules/blocks
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/blocks'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/blocks',
  },

  async setup(inline, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useLogger('druxt-blocks')

    // The options are read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions & { blocks?: DruxtBlocksModuleOptions } }

    // Core is installed below, and it requires the `baseUrl`.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions

    // Options given inline in the `modules` list go over those under `druxt.blocks`, as in 1.x. An inline `baseUrl`
    // is the site's when `druxt` names none.
    const { baseUrl, ...given } = inline as DruxtBlocksModuleOptions & { baseUrl?: string }
    if (baseUrl && !nuxtOptions.druxt.baseUrl) nuxtOptions.druxt.baseUrl = baseUrl
    if (Object.keys(given).length) nuxtOptions.druxt.blocks = { ...nuxtOptions.druxt.blocks, ...given }

    // The site's own options. `themes` is the module's option, and the rest are settings. The defaults are resolved
    // below Drupal's settings, so the site or Drupal can change them.
    const { themes: served, ...own } = nuxtOptions.druxt.blocks || {}
    addDruxtDefaults(nuxt, { blocks: { query: {}, visibility: { unknown: 'hide' } } satisfies DruxtBlocksSettings })

    // Adds core's CommonJS browser dependencies to the prebundle. They are chained through this module, for an app
    // that does not list core.
    await addPrebundle(nuxt, corePrebundle('@druxt/blocks'))

    await installDruxtModule(nuxt, '@druxt/core')

    // The public config gets the site's own options only, without `themes`. Core may have copied `druxt.blocks`
    // there already, so it is set again.
    const publicConfig = nuxt.options.runtimeConfig.public as Record<string, Record<string, unknown>>
    if (Object.keys(own).length) publicConfig.druxt!.blocks = own
    else delete publicConfig.druxt!.blocks

    // What the build read: the themes the site serves, and the theme of each of their placements. The languages are
    // core's read, `#druxt/languages`.
    //
    // The placements routes answer for these only. So no visitor can make the server read Drupal for a theme, a
    // placement or a language that the site does not have.
    //
    // Only Nitro can import the file, so no placement's id or uuid reaches the browser's bundle.
    const index = addTemplate({
      filename: 'druxt/blocks.mjs',
      write: true,
      getContents: async () => {
        let read: DruxtBlockIndex = { themes: [], blocks: {} }
        if (!nuxt.options._prepare) {
          try {
            read = servedIndex(await readBlockIndex(await createBuildClient(nuxtOptions.druxt!)), served)
          } catch (error) {
            const message = (error as Error)?.message || String(error)

            // A refusal stops the build. The site must fix it, and every region would render empty until it does.
            if (message.startsWith(DRUXT_E08001)) throw error
            logger.warn(`The block placements could not be read, so every region renders nothing until the next build: ${message}`)
          }
          // Drupal says nothing of what it withheld unless `jsonapi.debug` is on, so an empty list has two causes, and
          // the warning names both.
          if (!read.themes.length) logger.warn('Drupal lists no block placements, so every region renders nothing. The site may place no blocks, or Drupal may be withholding them from the build: grant the build\'s role the "access druxt resources" permission. To see what Drupal withheld, set `jsonapi.debug: true` under `parameters` in the services file of a development site, then rebuild its cache.')
        }

        return [
          `export const themes = ${JSON.stringify(read.themes)}`,
          `export const blocks = ${JSON.stringify(read.blocks)}`,
          '',
        ].join('\n')
      },
    })
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.alias = { ...nitroConfig.alias, [BLOCKS_IMPORT]: index.dst }
    })
    addTypeTemplate({
      filename: 'types/druxt-blocks.d.ts',
      getContents: () => [
        `declare module '${BLOCKS_IMPORT}' {`,
        '  export const themes: string[]',
        '  export const blocks: Record<string, string>',
        '}',
        '',
      ].join('\n'),
      // The types are given to the app as well as to Nitro, as entity's date format prefixes are. The app's typecheck
      // covers the server's files, with the app's config. Only the alias decides what a bundle can import, and the
      // app has no alias.
    }, { nuxt: true, nitro: true })

    // The server plugin holds the placements for the process, and clears them with the Druxt caches. The route
    // serves a theme's placements to the browser.
    addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/blocks')))
    addServerHandler({ route: `${DRUXT_API_BASE}/blocks/:theme/:prefix`, method: 'get', handler: await resolvePath(resolve('./runtime/server/routes/region')) })

    // This route serves one placement by its machine name or uuid, with its theme. It is for a `DruxtBlock` that
    // names no region.
    addServerHandler({ route: `${DRUXT_API_BASE}/blocks/-/:prefix/:block`, method: 'get', handler: await resolvePath(resolve('./runtime/server/routes/block')) })

    // The components are registered as sync, as core registers its own. A region renders a `DruxtBlock` for each
    // placement, and each would otherwise sit in an async wrapper instance.
    for (const name of ['DruxtBlock', 'DruxtBlockRegion']) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/${name}`)), global: 'sync' })
    }

    // The defaults for core's front-end block plugins. They are sync too, because the block resolves them by name.
    // A default has no root element of its own, and the block renders its element around it.
    for (const name of DRUXT_BLOCK_DEFAULTS) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/blocks/${name}`)), global: 'sync' })
    }

    const imports: Array<[string, string]> = [
      ['druxtBlockProps', './runtime/props'],
      ['druxtBlockRegionProps', './runtime/props'],
      ['useDruxtBlock', './runtime/composables'],
      ['useDruxtBlockRegion', './runtime/composables'],
    ]
    for (const [name, file] of imports) {
      addImports({ name, from: await resolvePath(resolve(file)) })
    }
  },
})
