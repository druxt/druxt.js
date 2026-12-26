import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { addComponent, addImports, addPlugin, addServerHandler, addServerPlugin, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, resolvePath, updateTemplates, useLogger } from '@nuxt/kit'
import type { DruxtWrapperFields } from '@druxt/core/fields'
import { getLanguages, optionLanguages } from '@druxt/core'
import type { DruxtLanguage, DruxtOptions } from '@druxt/core'
import { addDruxtDefaults, addPrebundle, corePrebundle, DRUXT_API_BASE, installDruxtModule } from '@druxt/core/kit'
import type { DruxtEntitySettings } from './runtime/types'
import { DRUXT_LABEL_FORMATTERS } from './runtime/field'
import { scanWrapperFields } from './utils/scan'

/** `druxt.entity` in nuxt.config. */
export type DruxtEntityModuleOptions = Partial<DruxtEntitySettings>

/**
 * The Druxt entity Nuxt module.
 *
 * It works standalone. It installs @druxt/core, @druxt/schema and @druxt/router itself, so an entity route renders
 * through DruxtRouterEntity.
 *
 * Settings are read from `druxt.entity`.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/entity'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 */
export default defineNuxtModule({
  meta: {
    name: '@druxt/entity',
  },

  async setup(options, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    // Read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
    const nuxtOptions = nuxt.options as unknown as { druxt?: DruxtOptions & { entity?: DruxtEntityModuleOptions } }
    // Core, installed below, requires the baseUrl.
    nuxtOptions.druxt = nuxtOptions.druxt || {} as DruxtOptions
    // Options given with the module entry, as `['@druxt/entity', { query }]`, are `druxt.entity`'s too. As in 1.x, one
    // given there wins over the same key under `druxt.entity`, and a `baseUrl` is used when the site sets none.
    const { baseUrl, ...inline } = options as DruxtEntityModuleOptions & { baseUrl?: string }
    if (baseUrl && !nuxtOptions.druxt.baseUrl) nuxtOptions.druxt.baseUrl = baseUrl
    if (Object.keys(inline).length) nuxtOptions.druxt.entity = { ...nuxtOptions.druxt.entity, ...inline }
    // The site's own options. The defaults are resolved below Drupal's settings, so either can change them.
    const own = nuxtOptions.druxt.entity
    addDruxtDefaults(nuxt, { entity: { query: {}, label: true, labelFormatters: [...DRUXT_LABEL_FORMATTERS], formatters: {}, headingIds: true } })

    for (const name of ['@druxt/core', '@druxt/schema', '@druxt/router']) {
      await installDruxtModule(nuxt, name)
    }
    // Only the site's own options are written, because core may have read them already.
    const publicConfig = nuxt.options.runtimeConfig.public as Record<string, Record<string, unknown>>
    if (own) publicConfig.druxt!.entity = own
    else delete publicConfig.druxt!.entity

    // getQuery() imports drupal-jsonapi-params, which is CommonJS.
    await addPrebundle(nuxt, [...corePrebundle('@druxt/entity'), '@druxt/entity > drupal-jsonapi-params'])

    // Registered sync, as core registers its own. An entity renders a DruxtField for each field, and each would
    // otherwise sit in an async wrapper instance.
    for (const name of ['DruxtEntity', 'DruxtField']) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/${name}`)), global: 'sync' })
    }
    // Registered lazy. A form renders on few pages, so its code loads with the page that uses it, not with the entry.
    for (const name of ['DruxtEntityForm', 'DruxtEntityFormButtons']) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/${name}`)), global: true })
    }
    // The entity route wrapper. It is sync because it renders on every entity route. Its priority is below the site's
    // own, so a site's DruxtRouterEntity component replaces it.
    addComponent({ name: 'DruxtRouterEntity', filePath: await resolvePath(resolve('./runtime/components/DruxtRouterEntity')), global: 'sync', priority: -1 })

    // The fields each Druxt component reads are found in its source. `query.schema: 'auto'` then asks Drupal for them
    // beside the display's.
    //
    // - A component outside the site's root, such as a layer's or a module's, is not scanned. It reads every field,
    //   because an unknown read is never answered with less.
    // - The components of Druxt's own packages are not wrappers, and are left out.
    //
    // A file belongs to a Druxt package when its nearest package.json is an `@druxt/` package's. The package decides,
    // not where the file sits. So a site laid out beside a vendored Druxt is still the site's.
    const packageNames = new Map<string, string | undefined>()
    const packageOf = (dir: string): string | undefined => {
      if (packageNames.has(dir)) return packageNames.get(dir)
      let name: string | undefined
      try {
        name = String((JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string }).name ?? '')
      } catch {
        const parent = dirname(dir)
        name = parent === dir ? undefined : packageOf(parent)
      }
      packageNames.set(dir, name)
      return name
    }
    const ownedByDruxt = (file: string): boolean => !!packageOf(dirname(file))?.startsWith('@druxt/')
    let wrapperFields: Record<string, DruxtWrapperFields> = {}
    // The scanned files, by path, with the wrappers each is a file of and what it reads. A file can be registered under
    // more than one name. A change in development scans the one file again.
    let scanned: Record<string, { names: Set<string>, read: DruxtWrapperFields }> = {}
    const scan = (file: string): DruxtWrapperFields => {
      try {
        return scanWrapperFields(readFileSync(file, 'utf8'))
      } catch {
        // A file that cannot be read reads every field.
        return '*'
      }
    }
    // A wrapper reads what each of its files reads, such as its `.client` and `.server` variants, which Nuxt lists as
    // two components under one name.
    // A name with a file the scan does not read reads every field.
    let unread = new Set<string>()
    const merge = (name: string): void => {
      const reads = Object.values(scanned).filter((entry) => entry.names.has(name)).map((entry) => entry.read)
      wrapperFields[name] = unread.has(name) || reads.includes('*') ? '*' : [...new Set(reads.flat())].sort()
    }
    // Nuxt calls components:extend from its app:templates hook, inside an app generation that writes the templates
    // after it. So a wrapper added or removed while the app runs is written with that generation, and the hook asks
    // for none of its own. One would scan the components again, and call this hook again, without end.
    nuxt.hook('components:extend', (components) => {
      wrapperFields = {}
      scanned = {}
      unread = new Set()
      const names = new Set<string>()
      for (const component of components) {
        const file = component.filePath
        if (!component.pascalName.startsWith('Druxt') || !file || ownedByDruxt(file)) continue
        names.add(component.pascalName)
        if (file.includes('node_modules') || relative(nuxt.options.rootDir, file).startsWith('..')) unread.add(component.pascalName)
        else if (scanned[file]) scanned[file].names.add(component.pascalName)
        else scanned[file] = { names: new Set([component.pascalName]), read: scan(file) }
      }
      for (const name of names) merge(name)
    })
    const wrapperTemplate = addTemplate({
      filename: 'druxt/wrapper-fields.mjs',
      getContents: () => `export default ${JSON.stringify(wrapperFields)}\n`,
    })
    nuxt.options.alias['#druxt/wrapper-fields'] = wrapperTemplate.dst
    // A wrapper edited in development is scanned again, and the map is rewritten.
    nuxt.hook('builder:watch', async (event, path) => {
      const file = isAbsolute(path) ? path : join(nuxt.options.srcDir, path)
      const entry = scanned[file]
      if (event !== 'change' || !entry) return
      entry.read = scan(file)
      for (const name of entry.names) merge(name)
      await updateTemplates({ filter: (template) => template.filename === 'druxt/wrapper-fields.mjs' })
    })
    addTypeTemplate({
      filename: 'types/druxt-wrapper-fields.d.ts',
      getContents: () => [
        `declare module '#druxt/wrapper-fields' {`,
        `  const wrapperFields: Record<string, string[] | '*'>`,
        '  export default wrapperFields',
        '}',
        '',
      ].join('\n'),
    })
    addPlugin(await resolvePath(resolve('./runtime/plugins/wrapper-fields')))

    // Drupal's date formats are held for the process, and cleared with the Druxt caches.
    addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/entity')))
    // The language prefixes the browser's route answers for, and each langcode's prefix, which is empty for none.
    // Both are read from Drupal at build.
    //
    // An unknown prefix is refused without a read. So no visitor can make the server read Drupal, or hold formats,
    // for prefixes the site lacks.
    const prefixes = addTemplate({
      filename: 'druxt/date-format-prefixes.mjs',
      write: true,
      getContents: async () => {
        let languages: DruxtLanguage[] = []
        if (!nuxt.options._prepare) {
          try {
            languages = await getLanguages(nuxtOptions.druxt!)
          } catch (error) {
            // The languages `druxt.prefixes` sets, as the core module and the client have them.
            languages = optionLanguages(nuxtOptions.druxt!)
            useLogger('druxt-entity').warn(`The site's languages could not be read, so the date format route answers only for ${languages.some((language) => language.prefix) ? 'the prefixes druxt.prefixes sets, and' : ''} no prefix: ${(error as Error)?.message || error}`)
          }
        }
        return [
          `export default ${JSON.stringify(languages.map((language) => language.prefix).filter(Boolean))}`,
          `export const langcodes = ${JSON.stringify(Object.fromEntries(languages.map((language) => [language.langcode, language.prefix])))}`,
          '',
        ].join('\n')
      },
    })
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.alias = { ...nitroConfig.alias, '#druxt/date-format-prefixes': prefixes.dst }
    })
    addTypeTemplate({
      filename: 'types/druxt-date-format-prefixes.d.ts',
      getContents: () => [
        `declare module '#druxt/date-format-prefixes' {`,
        '  const prefixes: string[]',
        '  export const langcodes: Record<string, string>',
        '  export default prefixes',
        '}',
        '',
      ].join('\n'),
    }, { nuxt: true, nitro: true })
    // The route that gives the held formats to the browser, which never reads them from Drupal.
    addServerHandler({ route: `${DRUXT_API_BASE}/date-formats/:prefix`, method: 'get', handler: await resolvePath(resolve('./runtime/server/routes/date-formats')) })

    const imports: Array<[string, string]> = [
      ['druxtEntityProps', './runtime/props'],
      ['druxtFieldProps', './runtime/props'],
      ['druxtEntityFormButtonsProps', './runtime/props'],
      ['useDruxtEntity', './runtime/composables'],
      ['useDruxtField', './runtime/composables'],
      ['useDruxtEntityForm', './runtime/form'],
    ]
    for (const [name, file] of imports) {
      addImports({ name, from: await resolvePath(resolve(file)) })
    }
  },
})
