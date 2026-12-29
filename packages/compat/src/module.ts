import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { addComponent, addImports, addPlugin, addServerPlugin, addVitePlugin, createResolver, defineNuxtModule, hasNuxtModule, installModule, resolveModule, resolvePath, useLogger } from '@nuxt/kit'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import type { DruxtOptions } from '@druxt/core'
import { addPrebundle, corePrebundle } from '@druxt/core/kit'
import { componentFile, isLegacyUnanswered, legacyAlias } from './utils/aliases'
import { moveLegacyAxios } from './utils/axios'
import { pageMiddleware } from './utils/page-middleware'
import { createCompatTransform } from './transform'
import type { TemplateRewrites } from './transform'
import { rewriteVText } from './v-text'

/**
 * Moves the site's `druxt.axios` out of its options, and warns once for each of its keys.
 *
 * `compat: { warn: false }` silences the warnings. The headers still move.
 *
 * The `warn` option is read from the site's config, because the move runs before compat's options are resolved.
 */
const moveAxios = (nuxt: Nuxt): void => {
  const warnings = moveLegacyAxios((nuxt.options as unknown as { druxt?: Record<string, unknown> }).druxt)
  if ((nuxt.options as unknown as { compat?: DruxtCompatOptions }).compat?.warn === false) return
  const logger = useLogger('druxt/compat')
  for (const warning of warnings) logger.warn(warning)
}

/**
 * Moves 1.x's `druxt.axios` out of the options before any Druxt module reads them.
 *
 * Nuxt reads the dependencies of every listed module before it sets any module up. So this runs before core and
 * every other Druxt module, whatever order the site lists them in.
 *
 * It returns no dependencies, because compat installs core itself.
 *
 * It is typed apart from the module, because the type of a module's dependencies names every module's options.
 */
const earlyOptions = (nuxt: Nuxt): Record<string, never> => {
  moveAxios(nuxt)
  return {}
}

/**
 * Gives each page whose 1.x `middleware` option names `auth` that middleware in its page meta.
 *
 * Nuxt 4 reads a page's middleware from its meta alone, and ignores the option. Any other name is left out, because a
 * Nuxt 2 middleware takes another argument.
 *
 * @param nuxt - The Nuxt instance.
 * @param pages - The site's pages, as Nuxt resolved them. Each page's children are read too.
 * @param unread - Told the file of a page whose option has a value that the source does not give.
 */
const guardPages = async (nuxt: Nuxt, pages: NuxtPage[], unread: (file: string) => void): Promise<void> => {
  for (const page of pages) {
    if (page.file) {
      const file = await resolvePath(page.file)
      const option = pageMiddleware(nuxt.vfs[page.file] ?? await readFile(file, 'utf8'), file)
      if (option.unread) unread(file)
      const own = [page.meta?.middleware ?? []].flat() as string[]
      if (option.names.includes('auth') && !own.includes('auth')) page.meta = { ...page.meta, middleware: [...own, 'auth'] }
    }
    if (page.children) await guardPages(nuxt, page.children, unread)
  }
}

/** The options of the compat module, under `compat` in `nuxt.config`. */
export interface DruxtCompatOptions {
  /**
   * Whether compat warns. The default is `true`.
   *
   * It covers three kinds of warning:
   *
   * - In development, one warning for each shim on each page load. It names the 2.x replacement.
   * - At build, one warning for each `druxt.axios` key.
   * - At build, one warning for each page whose `middleware` option has a value that the source does not give.
   */
  warn?: boolean
}

/**
 * The Druxt compat Nuxt module.
 *
 * It keeps the 1.x API working on the 2.x modules, so a 1.x site upgrades in steps. A site adds it in place of 1.x's
 * `druxt: { compat: true }`.
 *
 * It brings:
 *
 * - The options API `DruxtModule`.
 * - The 1.x wrapper mixins.
 * - A Vuex-shaped `$store`.
 * - Nuxt 2's `fetch()` and `head()` options.
 * - The 1.x package names as imports.
 * - A rewrite of a 1.x template's `:value` and `@input` on a Druxt tag to the 2.x model.
 * - druxt-auth 0.x's `$auth` and its `auth` route middleware, on a site with `druxt.auth`.
 *
 * It works standalone, because it installs `@druxt/core` itself.
 *
 * @see https://druxtjs.org/modules/compat
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/compat', '@druxt/site'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   },
 *   compat: { warn: true }
 * })
 */
export default defineNuxtModule<DruxtCompatOptions>({
  meta: {
    name: '@druxt/compat',
    configKey: 'compat',
  },

  defaults: {
    warn: true,
  },

  moduleDependencies: earlyOptions,

  async setup(options, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    // The options are read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions }

    // Core is installed below, and it requires the `baseUrl`.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions

    // When another module installs compat, Nuxt does not read compat's dependencies, so `druxt.axios` is moved here.
    // In that case core is set up first, and has copied the options into the public config, which the clients
    // read. So the copy is moved too.
    moveAxios(nuxt)
    moveLegacyAxios(nuxt.options.runtimeConfig.public.druxt as Record<string, unknown> | undefined)

    // Adds core's CommonJS browser dependencies to the prebundle. They are chained through this module, for an app
    // that does not list core.
    await addPrebundle(nuxt, corePrebundle('@druxt/compat'))

    if (!hasNuxtModule('@druxt/core')) await installModule('@druxt/core')

    nuxt.options.runtimeConfig.public.druxtCompat = { warn: options.warn !== false }

    // A 1.x page was guarded with nuxt/auth's `middleware: 'auth'`. Core's guard is `druxt-auth`, and Nuxt fails a
    // route that names a middleware the app does not have. So the old name runs core's guard, unless the site has a
    // middleware of that name itself. Core registered its own before this hook, when it was installed.
    nuxt.hook('app:resolve', (app) => {
      const guard = app.middleware.find((middleware) => middleware.name === 'druxt-auth')
      if (guard && !app.middleware.some((middleware) => middleware.name === 'auth')) app.middleware.push({ ...guard, name: 'auth' })
    })

    // The hook runs after Nuxt has read each page's `definePageMeta()`, so the middleware named there is kept.
    const told = new Set<string>()
    nuxt.hook('pages:resolved', (pages) => guardPages(nuxt, pages, (file) => {
      if (options.warn === false || told.has(file)) return
      told.add(file)
      useLogger('druxt/compat').warn(`the middleware option of ${file} is known only as the page runs, and Nuxt 4 does not read it. Name the middleware in definePageMeta().`)
    }))

    // The 1.x base component. It is registered globally, as 1.x's components directory registered it, and it can
    // be imported by name.
    const base = await resolvePath(resolve('./runtime/components/DruxtModule'))
    addComponent({ name: 'DruxtModule', filePath: base, global: 'sync' })
    addImports({ name: 'DruxtModule', from: base })

    // The plugin adds `$store`, `fetch()` and `head()`.
    addPlugin(await resolvePath(resolve('./runtime/plugins/compat')))

    // The template rewrites: `:value` and `@input` on a Druxt tag, and `v-text` on a component, become what Vue 3
    // renders. Each rewrite is counted by file.
    const rewrites: TemplateRewrites = { files: {} }
    const rewritten = new Set<string>()
    nuxt.options.vue.compilerOptions = nuxt.options.vue.compilerOptions || {}
    nuxt.options.vue.compilerOptions.nodeTransforms = [...(nuxt.options.vue.compilerOptions.nodeTransforms || []), createCompatTransform(rewrites)]

    // The 1.x package names and deep component paths resolve to compat's aliases. Each import is counted by file.
    //
    // A component's path resolves to a module that is made here, over the file that its package registers. It is not
    // looked up by name, because a site's own component of that name can import the path.
    const COMPONENT = '\0druxt-compat:'
    const imports: Record<string, number> = {}
    const imported = new Set<string>()

    // Each alias file is resolved to its built path once.
    const resolved = new Map<string, Promise<string>>()
    const aliasFile = (alias: string): Promise<string> => {
      let file = resolved.get(alias)
      if (!file) {
        file = resolvePath(resolve(`./runtime/aliases/${alias}`))
        resolved.set(alias, file)
      }
      return file
    }

    addVitePlugin({
      name: 'druxt:compat:aliases',
      enforce: 'pre',
      async resolveId(source, importer) {
        // A dependency's imports are left alone. A package that uses Vuex 4 keeps it.
        if (importer?.includes('/node_modules/')) return null
        const alias = legacyAlias(source)
        if (alias) {
          const file = importer || '(unknown)'
          // The client build and the server build both resolve the import. It is counted once.
          if (!imported.has(`${file}:${source}`)) {
            imported.add(`${file}:${source}`)
            imports[file] = (imports[file] || 0) + 1
          }
          const name = alias.replace(/^components\//, '')
          return name !== alias && componentFile(name) ? `${COMPONENT}${name}` : await aliasFile(alias)
        }

        if (isLegacyUnanswered(source)) {
          throw new Error(`[druxt/compat] ${importer || 'a file'} imports ${source}, which 2.x has no equivalent of: its plugins and server middleware are built into the modules.`)
        }
        return null
      },

      async load(id) {
        const name = id.startsWith(COMPONENT) ? id.slice(COMPONENT.length) : ''
        const original = componentFile(name)
        if (!original) return null
        const runtime = dirname(resolveModule(original.runtime, { url: new URL(import.meta.url) }))
        const files = [await resolvePath(resolve('./runtime/component')), await resolvePath(join(runtime, original.file))]
        return `import { registeredAlias } from ${JSON.stringify(files[0])}\nimport original from ${JSON.stringify(files[1])}\nexport default registeredAlias(${JSON.stringify(name)}, original)\n`
      },

      // Rewrites `v-text` on a component. It works on the single-file component's source, before the compiler reads
      // it.
      transform(code, id) {
        if (!id.endsWith('.vue') || id.includes('/node_modules/') || !code.includes('v-text')) return null
        const { code: rewrittenCode, count } = rewriteVText(code)
        if (!count) return null
        if (!rewritten.has(id)) {
          rewritten.add(id)
          rewrites.files[id] = (rewrites.files[id] || 0) + count
        }
        return { code: rewrittenCode, map: null }
      },
    })

    // The server plugin logs one line at start, with what the build still used of 1.x. It reads the counts from
    // this virtual module. The counts are read when Nitro bundles, which is after Vite has built the app.
    nuxt.hook('nitro:config', (config) => {
      config.virtual = config.virtual || {}
      config.virtual['#druxt/compat-manifest'] = () => `export default ${JSON.stringify({ imports, rewrites: rewrites.files })}`
    })
    addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/compat')))
  },
})

declare module 'nuxt/schema' {
  interface PublicRuntimeConfig {
    druxtCompat: { warn: boolean }
  }
}
