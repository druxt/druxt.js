// cspell:ignore crème brûlée (an accented path)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { manifestPath } from '../../packages/router/src/runtime/utils/static'
import type { DruxtPrerenderManifest } from '../../packages/router/src/runtime/utils/static'

const manifest: DruxtPrerenderManifest = { routes: ['/', '/en'], redirects: { '/node': '/en' } }
const found = () => new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/json' } })

describe('loadPrerenderManifest()', () => {
  // The read is held by the module, so each test loads its own copy.
  let loadPrerenderManifest: typeof import('../../packages/router/src/runtime/utils/static').loadPrerenderManifest
  const fetch = vi.fn<(input: string) => Promise<Response>>()

  beforeEach(async () => {
    vi.resetModules()
    fetch.mockReset()
    vi.stubGlobal('fetch', fetch)
    loadPrerenderManifest = (await import('../../packages/router/src/runtime/utils/static')).loadPrerenderManifest
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the manifest from the site, under the app\'s base URL', async () => {
    fetch.mockImplementation(async () => found())
    expect(await loadPrerenderManifest('/app/')).toEqual(manifest)
    expect(fetch).toHaveBeenCalledWith('/app/api/_druxt/prerender.json')
  })

  it('resolves null for a read the site does not answer ok, and for one that fails', async () => {
    fetch.mockImplementationOnce(async () => new Response('Not Found', { status: 404 }))
    expect(await loadPrerenderManifest('/')).toBeNull()
    fetch.mockImplementationOnce(async () => { throw new TypeError('fetch failed') })
    expect(await loadPrerenderManifest('/')).toBeNull()
    // A file that is not JSON, such as a host's fallback page served with a 200.
    fetch.mockImplementationOnce(async () => new Response('<!doctype html>', { status: 200 }))
    expect(await loadPrerenderManifest('/')).toBeNull()
  })

  it('reads again on the next call after a null read, and shares one read between callers arriving together', async () => {
    fetch.mockImplementation(async () => new Response('Not Found', { status: 404 }))
    expect(await Promise.all([loadPrerenderManifest('/'), loadPrerenderManifest('/')])).toEqual([null, null])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await loadPrerenderManifest('/')).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(2)
    fetch.mockImplementation(async () => found())
    expect(await loadPrerenderManifest('/')).toEqual(manifest)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  // A host can answer the manifest's URL with JSON of its own, with a 200.
  it('resolves null for JSON that is not a manifest, and reads again on the next call', async () => {
    const bodies = [
      '{}', 'null', '{"routes":"/"}', '{"routes":["/"]}', '{"routes":["/"],"redirects":[]}',
      // A member of the wrong type. Read as text, a `null` target would be followed as the path `null`.
      '{"routes":[],"redirects":{"/old":null}}', '{"routes":["/",1],"redirects":{}}',
    ]
    for (const body of bodies) {
      fetch.mockImplementationOnce(async () => new Response(body, { headers: { 'content-type': 'application/json' } }))
      expect(await loadPrerenderManifest('/')).toBeNull()
    }
    fetch.mockImplementation(async () => found())
    expect(await loadPrerenderManifest('/')).toEqual(manifest)
    expect(fetch).toHaveBeenCalledTimes(8)
  })

  // The build lists a page as it was linked, and a link can end in a slash.
  it('gives each page and each redirect without a trailing slash, as the middleware looks one up', async () => {
    const built = { routes: ['/', '/en/', '/old/'], redirects: { '/node/': '/en', '/': '/en' } }
    fetch.mockImplementation(async () => new Response(JSON.stringify(built), { headers: { 'content-type': 'application/json' } }))
    expect(await loadPrerenderManifest('/')).toEqual({ routes: ['/', '/en', '/old'], redirects: { '/node': '/en', '/': '/en' } })
  })

  // A redirect from a path to the same path with a slash would become a redirect to itself.
  it('leaves out a redirect that only adds or removes a trailing slash', async () => {
    const built = { routes: ['/about'], redirects: { '/about/': '/about', '/team': '/team/', '/old': '/about/' } }
    fetch.mockImplementation(async () => new Response(JSON.stringify(built), { headers: { 'content-type': 'application/json' } }))
    expect(await loadPrerenderManifest('/')).toEqual({ routes: ['/about'], redirects: { '/old': '/about/' } })
  })

  // The build lists a source decoded and keeps a target as its URL spells it. The middleware looks both up decoded.
  it('leaves out a redirect to the same page spelled percent-encoded, with a slash or a query', async () => {
    const built = { routes: ['/crème-brûlée'], redirects: { '/crème-brûlée': '/cr%C3%A8me-br%C3%BBl%C3%A9e/?from=old', '/old': '/cr%C3%A8me-br%C3%BBl%C3%A9e' } }
    fetch.mockImplementation(async () => new Response(JSON.stringify(built), { headers: { 'content-type': 'application/json' } }))
    expect(await loadPrerenderManifest('/')).toEqual({ routes: ['/crème-brûlée'], redirects: { '/old': '/cr%C3%A8me-br%C3%BBl%C3%A9e' } })
  })

  // Nuxt writes a redirect page's target under the app's base URL, and Nitro lists a link it crawled with it. Vue
  // Router adds the base URL to a path itself.
  it('gives each page, source and target as a path of the app, without its base URL', async () => {
    const built = {
      routes: ['/', '/app/en/about', '/app', '/application'],
      redirects: { '/old': '/app/en/about?page=2', '/app/older': '/app/', '/app/en/team': '/app/en/team/', '/away': 'https://other.test/app/x', '/beside': '//other.test/app/x' },
    }
    fetch.mockImplementation(async () => new Response(JSON.stringify(built), { headers: { 'content-type': 'application/json' } }))
    expect(await loadPrerenderManifest('/app/')).toEqual({
      routes: ['/', '/en/about', '/', '/application'],
      redirects: { '/old': '/en/about?page=2', '/older': '/', '/away': 'https://other.test/app/x', '/beside': '//other.test/app/x' },
    })
  })

  it('fetches a manifest it found once, however often it is asked for', async () => {
    fetch.mockImplementation(async () => found())
    const [first, second] = await Promise.all([loadPrerenderManifest('/'), loadPrerenderManifest('/')])
    expect(first).toEqual(manifest)
    expect(second).toBe(first)
    expect(await loadPrerenderManifest('/')).toBe(first)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('manifestPath()', () => {
  // The build lists a page by its decoded path, and Vue Router gives the path as the browser sends it.
  it('gives a path as the build lists it: decoded, with no trailing slash', () => {
    expect(manifestPath('/')).toBe('/')
    expect(manifestPath('/en/about/')).toBe('/en/about')
    expect(manifestPath('/caf%C3%A9/br%C3%BBl%C3%A9e/')).toBe('/café/brûlée')
    // The build leaves an encoded slash as it is, so it stays part of its segment.
    expect(manifestPath('/a%2Fb')).toBe('/a%2Fb')
  })

  it('gives a path that is not valid percent-encoding as it is', () => {
    expect(manifestPath('/100%/')).toBe('/100%')
  })
})
