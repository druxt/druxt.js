// cspell:ignore deutsch (a language prefix)
import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const held = vi.hoisted(() => ({ prefixes: [] as string[], attributes: { pattern: 'Y' } as Record<string, unknown> }))

// A site that serves English unprefixed, Spanish under `es` and German under `deutsch`.
vi.mock('#druxt/date-format-prefixes', () => ({ default: ['es', 'deutsch'], langcodes: { en: '', es: 'es', de: 'deutsch' } }))
vi.mock('../../packages/entity/src/runtime/server/utils/dateFormats', () => ({
  useDateFormatHold: () => ({
    get: async (prefix: string) => {
      held.prefixes.push(prefix)
      return [{ type: 'date_format--date_format', id: prefix || 'unprefixed', attributes: held.attributes, links: {} }]
    },
  }),
}))

/** A request to a route served alone, as Nitro serves it. */
const serve = async (route: string, file: string) => {
  const handler = (await import(file)).default as EventHandler
  const app = createApp().use(createRouter().get(route, handler))
  return toWebHandler(app)
}

describe('the date format route', () => {
  beforeEach(() => {
    held.prefixes.length = 0
    held.attributes = { pattern: 'Y' }
  })

  // The route is public, and reads Drupal as the build's account. It hands on what the formatters read, and no more.
  it('gives each format its id and pattern alone, whatever else Drupal gave the build', async () => {
    held.attributes = { drupal_internal__id: 'medium', pattern: 'D, m/d/Y - H:i', label: 'Default medium date', langcode: 'en', status: true, dependencies: { module: ['secret_module'] }, locked: false }
    const handle = await serve('/api/_druxt/date-formats/:prefix', '../../packages/entity/src/runtime/server/routes/date-formats')
    const response = await handle(new Request('http://site.test/api/_druxt/date-formats/en'))
    expect(await response.json()).toEqual([{ type: 'date_format--date_format', id: 'unprefixed', attributes: { drupal_internal__id: 'medium', pattern: 'D, m/d/Y - H:i' } }])
  })

  it('reads the unprefixed formats for a langcode its language is served unprefixed under', async () => {
    const handle = await serve('/api/_druxt/date-formats/:prefix', '../../packages/entity/src/runtime/server/routes/date-formats')
    const response = await handle(new Request('http://site.test/api/_druxt/date-formats/en'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([{ type: 'date_format--date_format', id: 'unprefixed', attributes: { pattern: 'Y' } }])
    expect(held.prefixes).toEqual([''])
  })

  it('reads a langcode\'s configured prefix, and a prefix as itself', async () => {
    const handle = await serve('/api/_druxt/date-formats/:prefix', '../../packages/entity/src/runtime/server/routes/date-formats')
    for (const name of ['de', 'deutsch', 'es', '-']) expect((await handle(new Request(`http://site.test/api/_druxt/date-formats/${name}`))).status, name).toBe(200)
    expect(held.prefixes).toEqual(['deutsch', 'deutsch', 'es', ''])
  })

  it('finds nothing, with no read, for a name the site has no language for', async () => {
    const handle = await serve('/api/_druxt/date-formats/:prefix', '../../packages/entity/src/runtime/server/routes/date-formats')
    expect((await handle(new Request('http://site.test/api/_druxt/date-formats/fr'))).status).toBe(404)
    expect(held.prefixes).toEqual([])
  })
})
