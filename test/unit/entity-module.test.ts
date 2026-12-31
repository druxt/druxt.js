import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { druxtDefaults } from '../../packages/core/src/kit'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

interface Loaded { nuxt: Nuxt, components: string[], imports: string[], priorities: Record<string, number | undefined> }

// addComponent() and addImports() extend the lists their hooks are called with.
const load = async (app: string): Promise<Loaded> => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures', app), ready: true, overrides: { _prepare: true } })
  const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync', priority?: number }> = []
  const imports: Array<{ name: string }> = []
  await nuxt.callHook('components:extend', components as never)
  await nuxt.callHook('imports:extend', imports as never)
  return {
    nuxt,
    // The components the module adds are the ones whose file is in the entity package.
    components: components.filter((component) => component.global && /packages\/entity\//.test(component.filePath || '')).map((component) => component.pascalName).sort(),
    imports: imports.map((entry) => entry.name),
    priorities: Object.fromEntries(components.filter((component) => /packages\/entity\//.test(component.filePath || '')).map((component) => [component.pascalName, component.priority])),
  }
}

let alone: Loaded
let withRouter: Loaded
let reversed: Loaded
let late: Loaded
let inline: Loaded
let inlineAndRoot: Loaded
beforeAll(async () => {
  alone = await load('entity-module')
  withRouter = await load('entity-router')
  reversed = await load('entity-router-reversed')
  late = await load('entity-router-late')
  inline = await load('entity-inline')
  inlineAndRoot = await load('entity-inline-root')
}, 120_000)
afterAll(async () => {
  await alone?.nuxt.close()
  await withRouter?.nuxt.close()
  await reversed?.nuxt.close()
  await late?.nuxt.close()
  await inline?.nuxt.close()
  await inlineAndRoot?.nuxt.close()
})

describe('the entity module', () => {
  it('installs core, schema and the router', () => {
    const names = alone.nuxt.options._installedModules.map((module) => module.meta?.name)
    expect(names).toEqual(expect.arrayContaining(['@druxt/core', '@druxt/schema', '@druxt/router', '@druxt/entity']))
    // Once, listed before or after entity. A module that installs it by name itself, as `late` does, runs it again.
    for (const [name, { nuxt }] of Object.entries({ withRouter, reversed })) {
      expect(nuxt.options._installedModules.filter((module) => module.meta?.name === '@druxt/router'), name).toHaveLength(1)
    }
  })

  it('copies only the site\'s own druxt.entity into the public runtime config', () => {
    expect((alone.nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).entity).toEqual({ query: { include: ['uid'] } })
    expect((withRouter.nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>)).not.toHaveProperty('entity')
  })

  // 1.x took its options with the module entry too, as `['druxt-entity', { query }]`.
  it('reads the options given with the module entry as druxt.entity, and a baseUrl given there when the site sets none', () => {
    const druxt = inline.nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
    expect(druxt.entity).toEqual({ query: { include: ['field_tags'] } })
    expect(druxt.baseUrl).toBe('https://inline.test')
  })

  it('lets an option given with the module entry win over the same key under druxt.entity, but not its baseUrl', () => {
    const druxt = inlineAndRoot.nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
    // The inline `query` replaces the site's whole, as 1.x's spread did, and the site's other keys stay.
    expect(druxt.entity).toEqual({ query: { include: ['field_tags'] }, label: false })
    expect(druxt.baseUrl).toBe('https://drupal.test')
  })

  it('registers its defaults, the query and the formatters empty and the label on, below Drupal and the site', () => {
    for (const { nuxt } of [alone, withRouter]) {
      expect(druxtDefaults(nuxt).entity).toEqual({ query: {}, label: true, labelFormatters: ['title_value_field_formatter'], formatters: {}, headingIds: true })
    }
  })

  // DruxtRouterEntity renders the route's entity, below a site's own component of that name.
  const FIVE = ['DruxtEntity', 'DruxtEntityForm', 'DruxtEntityFormButtons', 'DruxtField', 'DruxtRouterEntity']
  it('registers five components globally, DruxtRouterEntity among them, however the router module comes in', () => {
    for (const loaded of [alone, withRouter, reversed, late]) expect(loaded.components).toEqual(FIVE)
    // A site's components dir registers at priority 0 or above, so its own DruxtRouterEntity wins.
    expect(alone.priorities.DruxtRouterEntity).toBe(-1)
  })

  it('auto-imports every Druxt store: core\'s, the schema\'s and the router\'s', () => {
    expect(withRouter.imports).toEqual(expect.arrayContaining(['useDruxtStore', 'useDruxtSchemaStore', 'useDruxtRouterStore']))
  })

  it('adds the prop objects and composables as imports', () => {
    expect(alone.imports).toEqual(expect.arrayContaining(['druxtEntityProps', 'druxtFieldProps', 'druxtEntityFormButtonsProps', 'useDruxtEntity', 'useDruxtField', 'useDruxtEntityForm']))
  })

  // Druxt components by their source: what each reads, or `*` for a read the source does not show.
  it('writes the fields each Druxt component reads to #druxt/wrapper-fields, a layer\'s as every field, and scans an edit again', async () => {
    // Written for the test, inside the app's root, as a site's components dir holds them.
    const wrappers = join(root, 'test/unit/fixtures/entity-module/.wrappers')
    mkdirSync(wrappers, { recursive: true })
    const article = join(wrappers, 'DruxtEntityNodeArticle.vue')
    writeFileSync(article, '<template><p>{{ entity.attributes.field_subtitle }}</p></template>')
    writeFileSync(join(wrappers, 'DruxtEntityNodePage.vue'), '<template><p v-for="key in keys" :key="key">{{ entity?.attributes[key] }}</p></template>')
    onTestFinished(() => rmSync(wrappers, { recursive: true, force: true }))
    await alone.nuxt.callHook('components:extend', [
      { pascalName: 'DruxtEntityNodeArticle', filePath: article },
      { pascalName: 'DruxtEntityNodePage', filePath: join(wrappers, 'DruxtEntityNodePage.vue') },
      { pascalName: 'SiteHeader', filePath: article },
      // A layer's wrapper, outside the site's root, and one a module ships: neither is scanned.
      { pascalName: 'DruxtEntityNodeRecipe', filePath: join(root, '../layer/components/DruxtEntityNodeRecipe.vue') },
      { pascalName: 'DruxtEntityMediaImage', filePath: join(root, 'node_modules/druxt-contrib/components/DruxtEntityMediaImage.vue') },
      // A site laid out beside a vendored Druxt, its wrapper next to Druxt's packages: still not Druxt's, by its package.
      { pascalName: 'DruxtEntityNodeBeside', filePath: join(root, 'packages/site-beside/components/DruxtEntityNodeBeside.vue') },
      // Druxt's own components are not wrappers.
      { pascalName: 'DruxtEntity', filePath: join(root, 'packages/entity/dist/runtime/components/DruxtEntity.js') },
    ] as never)
    const template = alone.nuxt.options.build.templates.find((entry) => entry.filename === 'druxt/wrapper-fields.mjs')!
    const contents = () => template.getContents!({ nuxt: alone.nuxt, app: {} as never, options: {} })
    expect(await contents()).toBe(`export default ${JSON.stringify({ DruxtEntityNodeArticle: ['field_subtitle'], DruxtEntityNodePage: '*', DruxtEntityNodeRecipe: '*', DruxtEntityMediaImage: '*', DruxtEntityNodeBeside: '*' })}\n`)
    expect(alone.nuxt.options.alias['#druxt/wrapper-fields']).toBe(template.dst)

    writeFileSync(article, '<template><p>{{ entity.attributes.field_kicker }}</p></template>')
    await alone.nuxt.callHook('builder:watch', 'change', article)
    expect(JSON.parse((await contents()).replace('export default ', '')).DruxtEntityNodeArticle).toEqual(['field_kicker'])

    // A wrapper added or removed while the app runs: the components are scanned again. Nuxt calls components:extend
    // only from its app:templates hook, inside the app generation that then writes every template, this one
    // included. So the scan asks for no generation of its own: one would run components:extend again, and so on
    // without end, as the generation scans the components again until the outer one returns.
    const rewrites: unknown[] = []
    alone.nuxt.hook('builder:generateApp', (options) => { rewrites.push(options) })
    await alone.nuxt.callHook('app:templatesGenerated', {} as never, [], {})
    await alone.nuxt.callHook('components:extend', [{ pascalName: 'DruxtEntityNodeArticle', filePath: article }] as never)
    expect(rewrites).toHaveLength(0)
    expect(Object.keys(JSON.parse((await contents()).replace('export default ', '')))).toEqual(['DruxtEntityNodeArticle'])
  })

  it('writes the fields every variant of a wrapper reads, such as its .client and .server files, and every field when one reads every field', async () => {
    const wrappers = join(root, 'test/unit/fixtures/entity-module/.variants')
    mkdirSync(wrappers, { recursive: true })
    const client = join(wrappers, 'DruxtEntityNodeArticle.client.vue')
    const server = join(wrappers, 'DruxtEntityNodeArticle.server.vue')
    writeFileSync(client, '<template><p>{{ entity.attributes.field_kicker }}</p></template>')
    writeFileSync(server, '<template><p>{{ entity.attributes.field_subtitle }}</p></template>')
    onTestFinished(() => rmSync(wrappers, { recursive: true, force: true }))
    // Nuxt lists each variant as a component of its own, under the one name.
    await alone.nuxt.callHook('components:extend', [
      { pascalName: 'DruxtEntityNodeArticle', filePath: client, mode: 'client' },
      { pascalName: 'DruxtEntityNodeArticle', filePath: server, mode: 'server' },
    ] as never)
    const template = alone.nuxt.options.build.templates.find((entry) => entry.filename === 'druxt/wrapper-fields.mjs')!
    const read = async () => JSON.parse(String(await template.getContents!({ nuxt: alone.nuxt, app: {} as never, options: {} })).replace('export default ', '')).DruxtEntityNodeArticle
    expect(await read()).toEqual(['field_kicker', 'field_subtitle'])

    // An edit of one variant is scanned again, and joins the other's reads.
    writeFileSync(client, '<template><p>{{ entity.attributes.field_teaser }}</p></template>')
    await alone.nuxt.callHook('builder:watch', 'change', client)
    expect(await read()).toEqual(['field_subtitle', 'field_teaser'])

    writeFileSync(server, '<template><p>{{ entity.attributes[key] }}</p></template>')
    await alone.nuxt.callHook('builder:watch', 'change', server)
    expect(await read()).toBe('*')
  })

  // A site or a module can register one wrapper file under two names, and Nuxt lists both.
  it('writes what a file reads under every name it is registered as, and scans an edit again for each', async () => {
    const wrappers = join(root, 'test/unit/fixtures/entity-module/.shared')
    mkdirSync(wrappers, { recursive: true })
    const shared = join(wrappers, 'DruxtEntityNodeTeaser.vue')
    writeFileSync(shared, '<template><p>{{ entity.attributes.field_kicker }}</p></template>')
    onTestFinished(() => rmSync(wrappers, { recursive: true, force: true }))
    await alone.nuxt.callHook('components:extend', [
      { pascalName: 'DruxtEntityNodeTeaser', filePath: shared },
      { pascalName: 'DruxtEntityNodeCard', filePath: shared },
    ] as never)
    const template = alone.nuxt.options.build.templates.find((entry) => entry.filename === 'druxt/wrapper-fields.mjs')!
    const read = async () => JSON.parse(String(await template.getContents!({ nuxt: alone.nuxt, app: {} as never, options: {} })).replace('export default ', ''))
    expect(await read()).toEqual({ DruxtEntityNodeTeaser: ['field_kicker'], DruxtEntityNodeCard: ['field_kicker'] })
    writeFileSync(shared, '<template><p>{{ entity.attributes[key] }}</p></template>')
    await alone.nuxt.callHook('builder:watch', 'change', shared)
    expect(await read()).toEqual({ DruxtEntityNodeTeaser: '*', DruxtEntityNodeCard: '*' })
  })

  // druxt 0.26.0 built with the languages `druxt.prefixes` names when Drupal could not be read, as the client does.
  it('answers the date format route under each prefix druxt.prefixes sets when Drupal cannot be reached', async () => {
    const given = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/entity-module'), ready: true, overrides: { _prepare: true, druxt: { prefixes: { en: '', es: 'spanish' } } } as Record<string, unknown> })
    onTestFinished(() => given.close())
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const template = given.options.build.templates.find((entry) => entry.filename === 'druxt/date-format-prefixes.mjs')!
    given.options._prepare = false
    try {
      expect(await template.getContents!({ nuxt: given, app: {} as never, options: {} })).toBe('export default ["spanish"]\nexport const langcodes = {"en":"","es":"spanish"}\n')
    } finally {
      given.options._prepare = true
    }
  }, 120_000)
})
