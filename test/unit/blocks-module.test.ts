import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { druxtDefaults } from '../../packages/core/src/kit'
import { DRUXT_BLOCK_DEFAULTS } from '../../packages/blocks/src/module'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

/** Loads a fixture app. `_prepare` skips the build's reads of Drupal. */
const load = async (app: string): Promise<Nuxt> => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures', app), ready: true, overrides: { _prepare: true } })
  loaded.push(nuxt)
  return nuxt
}

let withOptions: Nuxt
let alone: Nuxt
beforeAll(async () => {
  withOptions = await load('blocks-module')
  alone = await load('blocks-alone')
}, 120_000)
afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('the blocks module', () => {
  it('installs core, and not the router, the menu or the breadcrumb', () => {
    const names = alone.options._installedModules.map((module) => module.meta?.name)
    expect(names).toEqual(expect.arrayContaining(['@druxt/core', '@druxt/blocks']))
    for (const name of ['@druxt/router', '@druxt/menu', '@druxt/breadcrumb']) expect(names).not.toContain(name)
  })

  it('registers its defaults, hiding a condition it cannot check, below Drupal and the site', () => {
    for (const nuxt of [withOptions, alone]) expect(druxtDefaults(nuxt).blocks).toEqual({ query: {}, visibility: { unknown: 'hide' } })
  })

  it('copies only the site\'s own druxt.blocks settings into the public runtime config, not the themes the build serves', () => {
    expect((withOptions.options.runtimeConfig.public.druxt as Record<string, unknown>).blocks).toEqual({ visibility: { unknown: 'show' } })
    expect(alone.options.runtimeConfig.public.druxt as Record<string, unknown>).not.toHaveProperty('blocks')
  })

  it('registers DruxtBlock, DruxtBlockRegion and every bundled block wrapper globally and sync', async () => {
    const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync' }> = []
    await alone.callHook('components:extend', components as never)
    const mine = components.filter((component) => /packages\/blocks\//.test(component.filePath || ''))
    expect(mine.map((component) => [component.pascalName, component.global])).toEqual(['DruxtBlock', 'DruxtBlockRegion', ...DRUXT_BLOCK_DEFAULTS].map((name) => [name, 'sync']))
    expect(DRUXT_BLOCK_DEFAULTS).toEqual(expect.arrayContaining(['DruxtBlockHelpBlock', 'DruxtBlockLocalActionsBlock', 'DruxtBlockLocalTasksBlock', 'DruxtBlockSystemMessagesBlock']))
  })

  it('serves the placements routes, and gives what the build read, #druxt/blocks, to Nitro alone', async () => {
    expect(alone.options.serverHandlers.find((handler) => handler.route === '/api/_druxt/blocks/:theme/:prefix')?.handler).toMatch(/packages\/blocks\/(src|dist)\/runtime\/server\/routes\/region/)
    expect(alone.options.serverHandlers.find((handler) => handler.route === '/api/_druxt/blocks/-/:prefix/:block')?.handler).toMatch(/packages\/blocks\/(src|dist)\/runtime\/server\/routes\/block/)
    // No app alias: the placements' ids and uuids never reach the browser bundle.
    expect(alone.options.alias).not.toHaveProperty('#druxt/blocks')
    // Each module's own nitro:config hook, given only an alias map: some others need more of Nitro's config than this.
    const nitroConfig = { alias: {} as Record<string, string> }
    const hooks = (alone.hooks as unknown as { _hooks: Record<string, Array<(config: unknown) => unknown>> })._hooks['nitro:config'] || []
    for (const hook of hooks) await Promise.resolve().then(() => hook(nitroConfig)).catch(() => undefined)
    expect(nitroConfig.alias['#druxt/blocks']).toMatch(/druxt\/blocks\.mjs$/)
  })

  it('imports the props objects and the composables', async () => {
    const imports: Array<{ name: string, from: string }> = []
    await alone.callHook('imports:extend', imports as never)
    for (const [name, file] of [['druxtBlockProps', 'props'], ['druxtBlockRegionProps', 'props'], ['useDruxtBlock', 'composables'], ['useDruxtBlockRegion', 'composables']]) {
      expect(imports.find((entry) => entry.name === name)?.from).toMatch(new RegExp(`packages/blocks/(src|dist)/runtime/${file}`))
    }
  })
})

// 1.x merged a module's inline options over its settings, as `modules: [['druxt-blocks', { query }]]`, and took an
// inline `baseUrl` when `druxt` named none.
describe('the blocks module\'s inline options', () => {
  it('takes options given inline in the modules list, over those in druxt.blocks', async () => {
    const inline = await load('blocks-inline')
    // An option given inline alone is read, and the inline query wins over the one `druxt.blocks` sets. The themes,
    // which only `druxt.blocks` sets, stay the module's own option.
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).blocks).toEqual({ query: { fields: ['langcode'] }, visibility: { unknown: 'show' } })
    // The inline `baseUrl` is the site's, as `druxt` names none.
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://drupal.test')
  }, 120_000)

  it('uses an inline baseUrl only when druxt names none', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/blocks-inline'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://root.test' } } as Record<string, unknown> })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://root.test')
    expect((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).blocks).toEqual({ query: { fields: ['langcode'] }, visibility: { unknown: 'show' } })
  }, 120_000)
})
