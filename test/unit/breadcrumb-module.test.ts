// cspell:ignore Inicio (Spanish, in a home label)
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { druxtDefaults } from '../../packages/core/src/kit'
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
  withOptions = await load('breadcrumb-module')
  alone = await load('breadcrumb-alone')
}, 120_000)
afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('the breadcrumb module', () => {
  it('installs core and the router, and not blocks or the menu', () => {
    const names = alone.options._installedModules.map((module) => module.meta?.name)
    expect(names).toEqual(expect.arrayContaining(['@druxt/core', '@druxt/router', '@druxt/breadcrumb']))
    expect(names).not.toContain('@druxt/blocks')
    expect(names).not.toContain('@druxt/menu')
  })

  it('registers no home label default, so an unset one reads as unset and Home is the crumb\'s own fallback', () => {
    for (const nuxt of [withOptions, alone]) expect(druxtDefaults(nuxt).breadcrumb).toEqual({})
  })

  it('copies only the site\'s own druxt.breadcrumb into the public runtime config', () => {
    expect((withOptions.options.runtimeConfig.public.druxt as Record<string, unknown>).breadcrumb).toEqual({ homeLabel: { en: 'Home', es: 'Inicio' } })
    expect(alone.options.runtimeConfig.public.druxt as Record<string, unknown>).not.toHaveProperty('breadcrumb')
  })

  it('registers DruxtBreadcrumb globally and sync', async () => {
    const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync' }> = []
    await alone.callHook('components:extend', components as never)
    const mine = components.filter((component) => /packages\/breadcrumb\//.test(component.filePath || ''))
    expect(mine.map((component) => [component.pascalName, component.global])).toEqual([['DruxtBreadcrumb', 'sync']])
  })

  it('imports druxtBreadcrumbProps and useDruxtBreadcrumb', async () => {
    const imports: Array<{ name: string, from: string }> = []
    await alone.callHook('imports:extend', imports as never)
    expect(imports.find((entry) => entry.name === 'druxtBreadcrumbProps')?.from).toMatch(/packages\/breadcrumb\/(src|dist)\/runtime\/props/)
    expect(imports.find((entry) => entry.name === 'useDruxtBreadcrumb')?.from).toMatch(/packages\/breadcrumb\/(src|dist)\/runtime\/composables/)
  })
})

// 1.x merged a module's inline options over its settings, as `modules: [['druxt-breadcrumb', { baseUrl }]]`, and took
// an inline `baseUrl` when `druxt` named none.
describe('the breadcrumb module\'s inline options', () => {
  it('takes an option given inline alone, and an inline baseUrl when druxt names none', async () => {
    const inline = await load('breadcrumb-inline')
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).breadcrumb).toEqual({ homeLabel: 'Start' })
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://drupal.test')
  }, 120_000)

  it('takes an inline option over the one in druxt.breadcrumb, and druxt.baseUrl over the inline one', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/breadcrumb-inline'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://root.test', breadcrumb: { homeLabel: 'Home' } } } as Record<string, unknown> })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).breadcrumb).toEqual({ homeLabel: 'Start' })
    expect((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://root.test')
  }, 120_000)
})
