import { createApp, createRouter, eventHandler, setResponseHeader, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The files' URLs on Drupal, as the server stored them from the decoupled settings.
const stored = vi.hoisted(() => ({ assets: {} as Record<string, string> }))
vi.mock('nitropack/runtime', () => ({ useStorage: () => ({ getItem: async () => stored.assets }) }))

/** The asset route served alone, as Nitro serves it, after the headers the site sets on each of its answers. */
const serve = async (site: Record<string, string> = {}) => {
  const handler = (await import('../../packages/core/src/runtime/server/routes/settingsAsset')).default as EventHandler
  const headers = eventHandler((event) => { for (const [name, value] of Object.entries(site)) setResponseHeader(event, name, value) })
  return toWebHandler(createApp().use(headers).use(createRouter().get('/api/_druxt/settings/assets/:name', handler)))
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

  it('answers a file with a policy that runs no script in it, in place of the host\'s own', async () => {
    stored.assets = { logo: 'https://cdn.test/logo.svg' }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(document.cookie)</script></svg>'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(svg, { status: 200, headers: [['content-type', 'image/svg+xml'], ['content-security-policy', 'default-src *']] })))
    const response = await (await serve())(visit('logo.svg'))
    // The file is the host's, as it sent it. A visitor who opens its URL gets it in a sandbox, where its script never runs.
    expect(await response.text()).toBe(svg)
    expect(response.headers.get('content-security-policy')).toBe('sandbox; default-src \'none\'; style-src \'unsafe-inline\'')
  })

  it('passes on the headers that describe the file, and no other of its host\'s', async () => {
    stored.assets = { logo: 'https://cdn.test/logo.svg' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<svg/>', { status: 200, headers: {
      'content-type': 'image/svg+xml', 'etag': '"1"', 'last-modified': 'Sat, 26 Dec 2026 00:00:00 GMT', 'vary': 'Accept',
      'clear-site-data': '"cookies", "storage"', 'strict-transport-security': 'max-age=0', 'access-control-allow-origin': '*', 'refresh': '0;url=https://cdn.test/', 'x-served-by': 'cdn',
    } })))
    const response = await (await serve({ 'strict-transport-security': 'max-age=31536000', 'x-site': 'mine' }))(visit('logo.svg'))
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'image/svg+xml', 'etag': '"1"', 'last-modified': 'Sat, 26 Dec 2026 00:00:00 GMT', 'vary': 'Accept',
      'cache-control': 'public, max-age=3600', 'content-security-policy': 'sandbox; default-src \'none\'; style-src \'unsafe-inline\'',
      // The site's own headers stay as the site set them.
      'strict-transport-security': 'max-age=31536000', 'x-site': 'mine',
    })
  })

  it('keeps an answer that failed out of every cache', async () => {
    stored.assets = { logo: 'https://cdn.test/logo.svg' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503, headers: [['content-type', 'text/plain'], ['cache-control', 'public, max-age=86400']] })))
    const response = await (await serve())(visit('logo.svg'))
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('follows no redirect itself: the visitor\'s browser is sent on, to an address made whole', async () => {
    stored.assets = { logo: 'https://cdn.test/theme/logo.svg' }
    const redirected = async (location: string) => {
      const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 302, headers: { location, 'cache-control': 'public, max-age=86400' } }))
      vi.stubGlobal('fetch', fetch)
      const response = await (await serve())(visit('logo.svg'))
      expect(fetch.mock.calls.map(([url, init]) => [url, init.redirect])).toEqual([['https://cdn.test/theme/logo.svg', 'manual']])
      expect(response.headers.get('cache-control')).toBe('no-store')
      return [response.status, response.headers.get('location')]
    }
    expect(await redirected('https://eu.cdn.test/logo.svg?v=2')).toEqual([302, 'https://eu.cdn.test/logo.svg?v=2'])
    // On the site's own origin, a relative address would name a page of the site.
    expect(await redirected('/v2/logo.svg')).toEqual([302, 'https://cdn.test/v2/logo.svg'])
    // Nothing a browser could load.
    expect(await redirected('file:///etc/passwd')).toEqual([502, null])
    expect(await redirected('https://')).toEqual([502, null])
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
