import { createStorage } from 'unstorage'
import type { Storage } from 'unstorage'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// What Drupal answers the read with: a document, or an error to throw.
const runtime = vi.hoisted(() => ({ storage: undefined as unknown, answer: undefined as unknown }))
vi.mock('nitropack/runtime', () => ({ defineNitroPlugin: (plugin: unknown) => plugin, useStorage: () => runtime.storage }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ public: { druxt: { baseUrl: 'https://drupal.test', endpoint: '/jsonapi' } } }) }))
vi.mock('../../packages/core/src/runtime/server/client', () => ({
  useDruxtServerClient: async () => ({
    get: async () => {
      if (runtime.answer instanceof Error) throw runtime.answer
      return runtime.answer
    },
  }),
}))

const read = { data: { data: { attributes: { consumer: null, settings: { 'system.site': { name: 'Partner Portal' }, 'olivero.settings': { logo: { url: '/logo.svg' } } }, theme: null } } } }
const refused = () => Object.assign(new Error('Forbidden'), { response: { status: 403 } })
const missing = () => Object.assign(new Error('Not Found'), { response: { status: 404 } })

/** The plugin started on a fresh storage, with the read it runs on a Druxt cache clear. */
const start = async (storage: Storage) => {
  runtime.storage = storage
  const hooked: Record<string, () => Promise<void>> = {}
  const plugin = (await import('../../packages/core/src/runtime/server/plugins/decoupledSettings')).default as unknown as (nitro: unknown) => Promise<void>
  await plugin({ hooks: { hook: (name: string, handler: () => Promise<void>) => { hooked[name] = handler } } })
  return hooked['druxt:cache:clear']!
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('the decoupled settings plugin', () => {
  it('drops what an earlier read stored when Drupal later refuses or publishes none, and keeps it with no answer', async () => {
    const storage = createStorage()
    runtime.answer = read
    const again = await start(storage)
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    expect(await storage.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })

    // Drupal does not answer: the last values stay.
    runtime.answer = new Error('fetch failed')
    await again()
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    expect(await storage.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })

    // Drupal refuses the reader: the settings come from the site's config alone, and the asset route serves nothing.
    runtime.answer = refused()
    await again()
    expect(await storage.getItem('decoupled-settings:assets')).toBeNull()
    expect(await storage.getItem('settings:default')).toEqual({ public: {}, server: {} })

    // A later read stores again, and a Drupal that then publishes none drops it again.
    runtime.answer = read
    await again()
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    runtime.answer = missing()
    await again()
    expect(await storage.getItem('decoupled-settings:assets')).toBeNull()
    expect(await storage.getItem('settings:default')).toEqual({ public: {}, server: {} })
  })

  it('leaves another fetcher\'s settings alone on a Drupal that never published any', async () => {
    const storage = createStorage()
    await storage.setItem('settings:default', { public: { siteUrl: 'https://site.test' }, server: { apiKey: 'k' } })
    runtime.answer = missing()
    const again = await start(storage)
    await again()
    expect(await storage.getItem('settings:default')).toEqual({ public: { siteUrl: 'https://site.test' }, server: { apiKey: 'k' } })
  })
})
