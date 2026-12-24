import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

  it('fetches a manifest it found once, however often it is asked for', async () => {
    fetch.mockImplementation(async () => found())
    const [first, second] = await Promise.all([loadPrerenderManifest('/'), loadPrerenderManifest('/')])
    expect(first).toEqual(manifest)
    expect(second).toBe(first)
    expect(await loadPrerenderManifest('/')).toBe(first)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
