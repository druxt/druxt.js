import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addImports, addPlugin, addServerHandler, addServerPlugin, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { buildAuth, buildCredentialsHint, createBuildClient, defaultLangcodeOf, getLanguages, optionLanguages } from '@druxt/core'
import { addDruxtDefaults, addPrebundle, corePrebundle, DRUXT_API_BASE, installDruxtModule } from '@druxt/core/kit'
import { isMapKey } from '@druxt/core/routes'
import type { DruxtLanguage, DruxtOptions } from '@druxt/core'
import { DruxtSchema } from './runtime/generator'
import { noSchemasMessage } from './utils/no-schemas'
import type { Schema as SchemaData } from './runtime/types'

/**
 * Serializes the parts of a schema that Drupal can translate: its fields, its groups and its third-party settings.
 *
 * A language's schema shares these with the default language's when Drupal translates nothing in it.
 */
const translatable = (schema: SchemaData): string => JSON.stringify([schema.fields, schema.groups, schema.config.thirdPartySettings])

/** The schema template's empty module. It is used for `nuxt prepare`, and for a build that could not read Drupal. */
const EMPTY = 'export default {}\nexport const localized = {}\nexport const excluded = []\n'

/** The `druxt.schema` options in nuxt.config. */
export interface DruxtSchemaModuleOptions {
  /** Patterns a schema id must match for the schema to be generated. One pattern alone is read as a list of it. */
  filter?: Array<string | RegExp>

  /**
   * Whether the server regenerates a schema after a Druxt cache clear. It reads Drupal through the build Consumer.
   *
   * It is on by default, and off for a site with no Nuxt server.
   */
  refresh?: boolean

  /**
   * Entity types with no page of their own, besides the ones Druxt knows.
   *
   * No display is synthesized for these types. An example is a contrib type that is rendered only inside another.
   */
  withoutPages?: string[]
}

/**
 * The Druxt schema Nuxt module.
 *
 * It builds one schema for each Drupal display at build time. The schemas are written to the build directory, where
 * the runtime imports them lazily.
 *
 * `nuxt start` never runs modules, so a production start does not need Drupal. `nuxt prepare` skips the fetch.
 *
 * Its options are set under `druxt.schema`. Options given inline, as `['@druxt/schema', { filter }]` in the `modules`
 * list, go over them.
 *
 * @see {@link https://druxtjs.org/modules/schema|Schema module guide}
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/schema'],
 *   druxt: {
 *     baseUrl: 'https://example.com'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/schema',
  },

  async setup(inline, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useLogger('druxt-schema')

    // The options are read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions & { schema?: DruxtSchemaModuleOptions } }

    // Core is installed below, and it requires the `baseUrl`.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions

    // `own` is the site's own options. Options given inline in the `modules` list go over those under `druxt.schema`,
    // as in 1.x. At runtime the defaults rank below Drupal's settings. For the build they are merged here.
    //
    // A filter that is one pattern, not a list, is read as a list of that pattern.
    // A `baseUrl` there is Drupal's, as 1.x read it, and is used only when `druxt.baseUrl` is not set.
    const { baseUrl, ...given } = inline as DruxtSchemaModuleOptions & { baseUrl?: string }
    if (baseUrl && !nuxtOptions.druxt.baseUrl) nuxtOptions.druxt.baseUrl = baseUrl
    const merged = Object.keys(given).length ? { ...nuxtOptions.druxt.schema, ...given } : nuxtOptions.druxt.schema
    const own = merged?.filter === undefined ? merged : { ...merged, filter: [merged.filter].flat() }
    addDruxtDefaults(nuxt, { schema: { refresh: true, filter: [] } })
    nuxtOptions.druxt.schema = { filter: [], refresh: true, ...own }

    // DruxtSchema's drupal-jsonapi-params is CommonJS. Under pnpm, Vite's development server finds it only when it is
    // pre-bundled by its nested name. Core's own are chained through this module, for an app that does not list core.
    await addPrebundle(nuxt, ['@druxt/schema > drupal-jsonapi-params', ...corePrebundle('@druxt/schema')])

    await installDruxtModule(nuxt, '@druxt/core')

    // Only the site's own options go into the public runtime config. A RegExp does not serialize, so each filter is
    // written as a string, and the server route rebuilds it.
    const { refresh } = nuxtOptions.druxt.schema
    const publicDruxt = nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
    if (own) publicDruxt.schema = { ...own, ...(own.filter ? { filter: own.filter.map(String) } : {}) }
    else delete publicDruxt.schema

    const dir = join(nuxt.options.buildDir, 'druxt/schemas')
    // The schemas of a language served with no prefix that is not the default language. A folder under `dir` could be
    // a language's prefix.
    const unprefixedDir = join(nuxt.options.buildDir, 'druxt/schemas-unprefixed')
    let generated: Promise<{ ids: string[], localized: Record<string, string[]>, excluded: string[] }> | undefined

    // The site's languages, read once for the build. They give each language's schemas, and the route's prefixes.
    let languages: Promise<DruxtLanguage[]> | undefined
    const readLanguages = (): Promise<DruxtLanguage[]> => (languages ||= getLanguages(nuxtOptions.druxt!).catch((error: Error) => {
      // The languages `druxt.prefixes` names are built, as the core module and the client have them.
      const given = optionLanguages(nuxtOptions.druxt!)
      logger.warn(`The site's languages could not be read, so ${given.length ? `the schemas are built for the languages druxt.prefixes sets, ${given.map((language) => language.langcode).join(', ')}` : 'every language uses the default language\'s schemas'}: ${error?.message || error}`)
      return given
    }))

    // Why the schemas could not be generated.
    //
    // After a failure the template emits an empty module, so Nuxt reports no template error and Vite finds the import.
    // The build then stops in this hook, before bundling, with this explanation as its error.
    let failure: Error | undefined
    nuxt.hook('build:before', () => {
      if (failure) throw failure
    })

    // The template maps each schema id to a lazy import, so each schema is its own chunk.
    //
    // - `localized` holds each other language's schemas, by prefix, where Drupal translates the config, such as a label
    //   or a suffix. The rest are the default language's.
    // - `excluded` lists the ids that the filter excluded.
    addTemplate({
      filename: 'druxt/schemas.mjs',
      write: true,
      async getContents() {
        if (nuxt.options._prepare) return EMPTY

        generated = generated || (async () => {
          const options = nuxtOptions.druxt!
          // The languages are read first, as 0.13.0 read them. The default language's schemas are read under its own
          // prefix, such as `/en`, so their labels are that language's, whatever Drupal answers an unprefixed request
          // in. A default language with no prefix is read unprefixed, as a site with one language always is.
          const read = await readLanguages()
          const defaultLangcode = defaultLangcodeOf(options, read)
          const languageOptions = read.length ? { prefixes: Object.fromEntries(read.map((language) => [language.langcode, language.prefix])), defaultLangcode: defaultLangcode || '' } : {}
          // The client reads as the build user when build credentials are set, so restricted displays are read.
          const druxtClient = await createBuildClient({ ...options, ...languageOptions })
          // The generator reads with that client, so it gets none of the site's visitor sign-in options.
          const druxtSchema = new DruxtSchema(options.baseUrl, { ...options, auth: undefined, druxtClient })
          const auth = buildAuth(options)
          const { schemas, excluded } = await druxtSchema.get().catch((error: Error) => {
            // The message keeps Drupal's list of required permissions. The hint names the credentials or the scope.
            throw new Error(`Druxt schemas could not be generated: ${error.message} ${buildCredentialsHint(auth, error)}`.trim(), { cause: error })
          })
          if (!Object.keys(schemas).length) {
            throw new Error(noSchemasMessage(buildCredentialsHint(auth)))
          }
          await mkdir(dir, { recursive: true })
          await Promise.all(Object.entries(schemas)
            .filter(([, schema]) => schema)
            .map(([id, schema]) => writeFile(join(dir, `${id}.json`), JSON.stringify(schema))))

          // Each other language's schemas are read under its prefix, so they carry Drupal's translation of the config.
          // A schema that Drupal translates nothing in is the default language's, and is written once.
          //
          // The schemas are kept by prefix, and a map can keep nothing under a prefix such as `__proto__`. A language
          // with one is built as the default language is.
          //
          // A language served with no prefix that is not the default, as when `druxt.defaultLangcode` chooses a language
          // under a prefix, is kept under the empty prefix, with its chunks in a folder of their own.
          //
          // A generator is given the langcode, which the client reads under the language's prefix, the empty one
          // included. A prefix can be another language's langcode, and the client would read that language for it.
          const localized: Record<string, string[]> = {}
          const others = read.filter((language) => language.langcode !== defaultLangcode && (language.prefix ? isMapKey(language.prefix) : true))
          for (const { langcode, prefix } of others.filter((language, index) => language.prefix || others.findIndex((first) => !first.prefix) === index)) {
            const own = await new DruxtSchema(options.baseUrl, { ...options, auth: undefined, druxtClient, prefix: langcode }).get().catch((error: Error) => {
              logger.warn(`Druxt schemas for ${prefix ? `the language prefix ${prefix}` : `the language ${langcode}, served with no prefix,`} could not be generated, so it uses the default language's: ${error.message}`)
              return undefined
            })
            const ids = Object.entries(own?.schemas || {})
              .filter(([id, schema]) => schema && schemas[id] && translatable(schema) !== translatable(schemas[id]!))
              .map(([id]) => id)
            if (!ids.length) continue
            const folder = prefix ? join(dir, prefix) : unprefixedDir
            await mkdir(folder, { recursive: true })
            await Promise.all(ids.map((id) => writeFile(join(folder, `${id}.json`), JSON.stringify(own!.schemas[id]))))
            localized[prefix] = ids
          }
          const translated = Object.values(localized).reduce((count, ids) => count + ids.length, 0)
          logger.success(`Druxt schemas generated: ${Object.keys(schemas).length}${translated ? `, and ${translated} translated` : ''}`)
          return { ids: Object.keys(schemas), localized, excluded }
        })()

        let result: Awaited<typeof generated>
        try {
          result = await generated
        } catch (error) {
          failure = error as Error
          return EMPTY
        }
        const { ids, localized, excluded } = result
        // The specifier is written as a string literal whole: a language prefix is a site's text, and can hold a quote.
        const chunk = (path: string) => `() => import(${JSON.stringify(`${path}.json`)}).then((m) => m.default || m)`
        return [
          `export default {\n${ids.map((id) => `  ${JSON.stringify(id)}: ${chunk(`./schemas/${id}`)},`).join('\n')}\n}`,
          `export const localized = {\n${Object.entries(localized).map(([prefix, own]) => `  ${JSON.stringify(prefix)}: {\n${own.map((id) => `    ${JSON.stringify(id)}: ${chunk(prefix ? `./schemas/${prefix}/${id}` : `./schemas-unprefixed/${id}`)},`).join('\n')}\n  },`).join('\n')}\n}`,
          `export const excluded = ${JSON.stringify(excluded)}`,
          '',
        ].join('\n')
      },
    })

    // The template's type declaration, so the plugin's import of it typechecks.
    addTypeTemplate({
      filename: 'types/druxt-schemas.d.ts',
      getContents: () => [
        `declare module '#build/druxt/schemas.mjs' {`,
        `  const schemas: Record<string, () => Promise<import('@druxt/schema/types').Schema>>`,
        `  export const localized: Record<string, Record<string, () => Promise<import('@druxt/schema/types').Schema>>>`,
        '  export const excluded: string[]',
        '  export default schemas',
        '}',
        '',
      ].join('\n'),
    })

    addPlugin(resolve('./runtime/plugins/schema'))

    for (const [name, file] of [['useDruxtSchema', './runtime/composables'], ['useDruxtSchemaStore', './runtime/store']] as const) {
      addImports({ name, from: await resolvePath(resolve(file)) })
    }

    if (refresh) {
      // This template holds two things for the server.
      //
      // The first is the language prefixes the route regenerates under, read from Drupal at build. An unknown prefix
      // is refused without a read, so no visitor can make the server read Drupal for a prefix the site lacks.
      //
      // The second is the base URL the build read the schemas from. A server that starts with another base URL
      // regenerates the schemas at once.
      const prefixes = addTemplate({
        filename: 'druxt/schema-prefixes.mjs',
        write: true,
        getContents: async () => [
          `export default ${JSON.stringify(nuxt.options._prepare ? [] : (await readLanguages()).map((language) => language.prefix).filter(Boolean))}`,
          `export const buildBaseUrl = ${JSON.stringify(nuxtOptions.druxt?.baseUrl || '')}`,
          '',
        ].join('\n'),
      })
      nuxt.hook('nitro:config', (nitroConfig) => {
        nitroConfig.alias = { ...nitroConfig.alias, '#druxt/schema-prefixes': prefixes.dst }
      })
      addTypeTemplate({
        filename: 'types/druxt-schema-prefixes.d.ts',
        getContents: () => [`declare module '#druxt/schema-prefixes' {`, '  const prefixes: string[]', '  export default prefixes', '  export const buildBaseUrl: string', '}', ''].join('\n'),
      }, { nuxt: true, nitro: true })
      const handler = await resolvePath(resolve('./runtime/server/routes/schema'))
      // The default language's route has no prefix. Each language also has a route under its prefix.
      addServerHandler({ route: `${DRUXT_API_BASE}/schema/:id`, handler })
      addServerHandler({ route: `${DRUXT_API_BASE}/schema/:prefix/:id`, handler })
      addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/schema')))
    }
  },
})
