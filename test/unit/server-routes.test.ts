// cspell:ignore deutsch (a language prefix)
import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const held = vi.hoisted(() => ({ prefixes: [] as string[] }))

// A site that serves English unprefixed, Spanish under `es` and German under `deutsch`.
vi.mock('#druxt/date-format-prefixes', () => ({ default: ['es', 'deutsch'], langcodes: { en: '', es: 'es', de: 'deutsch' } }))
vi.mock('../../packages/entity/src/runtime/server/utils/dateFormats', () => ({
  useDateFormatHold: () => ({
    get: async (prefix: string) => {
      held.prefixes.push(prefix)
      return [{ type: 'date_format--date_format', id: prefix || 'unprefixed', attributes: { pattern: 'Y' }, links: {} }]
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
