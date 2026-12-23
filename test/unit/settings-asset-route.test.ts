import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The files' URLs on Drupal, as the server stored them from the decoupled settings.
const stored = vi.hoisted(() => ({ assets: {} as Record<string, string> }))
vi.mock('nitropack/runtime', () => ({ useStorage: () => ({ getItem: async () => stored.assets }) }))

/** The asset route served alone, as Nitro serves it. */
const serve = async () => {
  const handler = (await import('../../packages/core/src/runtime/server/routes/settingsAsset')).default as EventHandler
  return toWebHandler(createApp().use(createRouter().get('/api/_druxt/settings/assets/:name', handler)))
}

/** A visitor's request for an asset, signed in on the site. */
const visit = (name: string) => new Request(`http://site.test/api/_druxt/settings/assets/${name}`, {
  headers: { accept: 'image/svg+xml', cookie: 'druxt.auth.access_token=secret; other=1', authorization: 'Bearer secret', 'x-custom': '1' },
})

afterEach(() => {
  vi.unstubAllGlobals()
  stored.assets = {}
})

describe('the settings asset route', () => {
  it('asks the file\'s host with the Accept header alone, never a cookie or a token of the visitor\'s', async () => {
    stored.assets = { logo: 'https://cdn.test/logo.svg' }
    const sent: Array<{ url: string, headers: Headers }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, headers: new Headers(init.headers) })
      return new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } })
    }))
    const response = await (await serve())(visit('logo.svg'))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<svg/>')
    expect(sent.map(({ url }) => url)).toEqual(['https://cdn.test/logo.svg'])
    expect([...sent[0]!.headers.keys()]).toEqual(['accept'])
    expect(sent[0]!.headers.get('accept')).toBe('image/svg+xml')
  })

  it('gives the visitor no cookie the file\'s host sets, and an hour of cache whatever the host says', async () => {
    stored.assets = { favicon: 'https://drupal.test/favicon.ico' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ico', { status: 200, headers: [['content-type', 'image/x-icon'], ['set-cookie', 'track=1; Path=/'], ['cache-control', 'no-store']] })))
    const response = await (await serve())(visit('favicon.ico'))
    expect(response.status).toBe(200)
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(response.headers.get('content-type')).toBe('image/x-icon')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
  })

  it('answers 404 for a name it does not know, and for a file the settings do not name', async () => {
    stored.assets = { logo: 'https://cdn.test/logo.svg' }
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const handle = await serve()
    expect((await handle(visit('settings.json'))).status).toBe(404)
    expect((await handle(visit('favicon.ico'))).status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })
})
