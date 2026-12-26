import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useNuxtApp, useRuntimeConfig, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import middleware from '../../packages/router/src/runtime/middleware/router'

const to = { fullPath: '/node/1' } as Parameters<typeof middleware>[0]

// The target page's prerendered payload, as a static build serves it, or none.
const { loadPayload } = vi.hoisted(() => ({ loadPayload: vi.fn(async (): Promise<unknown> => null) }))
mockNuxtImport('loadPayload', () => loadPayload)

describe('the route middleware', () => {
  afterEach(() => {
    useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = {}
    vi.restoreAllMocks()
  })

  it('resolves the route by default', async () => {
    const get = vi.spyOn(useDruxtRouterStore(useNuxtApp().$pinia), 'get').mockResolvedValue({} as never)
    await middleware(to, to)
    expect(get).toHaveBeenCalledWith('/node/1')
  })

  // A static build: the backend is gone, and the target page's payload holds its route.
  it('resolves a route from the target page\'s prerendered payload, asking Drupal nothing', async () => {
    const route = { component: 'druxt-entity', isHomePath: false, label: 'Prerendered', resolvedPath: '/static/page', props: {} }
    loadPayload.mockResolvedValueOnce({ data: { 'druxt:route:/static/page': route } })
    const fetch = vi.fn(async () => { throw new Error('The backend is blocked.') })
    vi.stubGlobal('fetch', fetch)
    const page = { fullPath: '/static/page', path: '/static/page' } as Parameters<typeof middleware>[0]
    expect(await middleware(page, page)).toBeUndefined()
    expect(loadPayload).toHaveBeenCalledWith('/static/page')
    expect(fetch).not.toHaveBeenCalled()
    const store = useDruxtRouterStore(useNuxtApp().$pinia)
    expect(store.route).toEqual(route)
    // Back again: the store answers, with no payload read.
    loadPayload.mockClear()
    expect(await middleware(page, page)).toBeUndefined()
    expect(loadPayload).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  // A link or a static host can add a trailing slash. Nuxt loads the one payload for both spellings of the path, and
  // the route in it is under the path without the slash.
  it('resolves a route from the payload at the page\'s path with a trailing slash, asking Drupal nothing', async () => {
    const route = { component: 'druxt-entity', isHomePath: false, label: 'Prerendered', resolvedPath: '/static/slash', props: {} }
    loadPayload.mockResolvedValueOnce({ data: { 'druxt:route:/static/slash': route } })
    const fetch = vi.fn(async () => { throw new Error('The backend is blocked.') })
    vi.stubGlobal('fetch', fetch)
    const page = { fullPath: '/static/slash/?page=2', path: '/static/slash/' } as Parameters<typeof middleware>[0]
    expect(await middleware(page, page)).toBeUndefined()
    expect(loadPayload).toHaveBeenCalledWith('/static/slash/')
    expect(fetch).not.toHaveBeenCalled()
    expect(useDruxtRouterStore(useNuxtApp().$pinia).route).toEqual(route)
  })

  // The store keys a route by its pathname alone, so a query string or a trailing slash names the route it holds.
  it('answers a path with a query string and a trailing slash from the store, reading no payload', async () => {
    const store = useDruxtRouterStore(useNuxtApp().$pinia)
    const route = { component: 'druxt-entity', isHomePath: false, label: 'Held', resolvedPath: '/held/page', props: {} }
    store.addRoute({ path: '/held/page', route })
    const fetch = vi.fn(async () => { throw new Error('The backend is blocked.') })
    vi.stubGlobal('fetch', fetch)
    loadPayload.mockClear()
    const page = { fullPath: '/held/page/?page=2#top', path: '/held/page/' } as Parameters<typeof middleware>[0]
    expect(await middleware(page, page)).toBeUndefined()
    expect(loadPayload).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(store.route).toEqual(route)
  })

  it('asks Drupal for a route neither the store nor a payload holds', async () => {
    const get = vi.spyOn(useDruxtRouterStore(useNuxtApp().$pinia), 'getRoute').mockResolvedValue({ label: 'Live' } as never)
    const page = { fullPath: '/live/page', path: '/live/page' } as Parameters<typeof middleware>[0]
    await middleware(page, page)
    expect(loadPayload).toHaveBeenCalledWith('/live/page')
    expect(get).toHaveBeenCalledWith('/live/page')
  })

  it('does nothing when druxt.router.middleware is false', async () => {
    useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { router: { middleware: false } }
    const get = vi.spyOn(useDruxtRouterStore(useNuxtApp().$pinia), 'get').mockResolvedValue({} as never)
    expect(await middleware(to, to)).toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })

  // 1.x turned the middleware off for any value that is set and falsy. An environment variable gives `0`, and so can
  // a setting Drupal publishes.
  it.each([0, '', null])('does nothing when druxt.router.middleware is %j, as when it is false', async (value) => {
    useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { router: { middleware: value } }
    const get = vi.spyOn(useDruxtRouterStore(useNuxtApp().$pinia), 'get').mockResolvedValue({} as never)
    expect(await middleware(to, to)).toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })
})

// A static build, as `nuxt generate` makes it: the site serves the list of the pages and redirect pages the build
// wrote, and the middleware reads it for a route neither the store nor the target page's payload holds.
describe('the route middleware, on a static build', () => {
  const MANIFEST = '/api/_druxt/prerender.json'
  const built = { routes: ['/', '/en', '/en/about'], redirects: { '/node': '/en', '/old/about': '/en/about', '/old/café': '/en/about' } }
  // What the site answers for the list: the build's, or a 404 from a site with none.
  let served: typeof built | undefined
  const site = vi.fn(async (input: string) => {
    if (String(input).endsWith(MANIFEST)) return served ? new Response(JSON.stringify(served), { headers: { 'content-type': 'application/json' } }) : new Response('Not Found', { status: 404 })
    throw new Error('The backend is out of reach.')
  })
  const druxt = () => useRuntimeConfig().public.druxt as { staticBuild?: boolean, staticHybrid?: boolean }
  const store = () => useDruxtRouterStore(useNuxtApp().$pinia)
  const reads = () => site.mock.calls.filter(([input]) => String(input).endsWith(MANIFEST))

  beforeEach(() => {
    druxt().staticBuild = true
    served = built
    site.mockClear()
    loadPayload.mockClear()
    vi.stubGlobal('fetch', site)
  })
  afterEach(() => {
    delete druxt().staticBuild
    delete druxt().staticHybrid
    vi.unstubAllGlobals()
  })

  // As Nuxt runs a route middleware: its redirect is returned, and its abort thrown.
  const run = async (path: string, fullPath = path) => {
    const nuxtApp = useNuxtApp() as unknown as { _processingMiddleware?: boolean }
    const page = { path, fullPath } as Parameters<typeof middleware>[0]
    nuxtApp._processingMiddleware = true
    try {
      return await middleware(page, page)
    } finally {
      nuxtApp._processingMiddleware = false
    }
  }

  // First, while no list is held: a site that serves none is asked again on the next navigation.
  it('asks Drupal, as a live site does, when the site serves no list of its pages', async () => {
    served = undefined
    const get = vi.spyOn(store(), 'get').mockResolvedValue({ error: { statusCode: 503, message: 'Out of reach.' } } as never)
    // Nothing says the page was not built, so the backend's error stands.
    await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 503 })
    expect(get).toHaveBeenCalledWith('/never-built')
    await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 503 })
    expect(reads()).toHaveLength(2)
  })

  it('follows a redirect page the build wrote, at its path with a trailing slash too, asking Drupal nothing', async () => {
    const get = vi.spyOn(store(), 'get')
    expect(await run('/node')).toBe('/en')
    expect(await run('/old/about/', '/old/about/?page=2')).toBe('/en/about')
    // The build lists it decoded, and the browser sends it encoded.
    expect(await run('/old/caf%C3%A9')).toBe('/en/about')
    expect(get).not.toHaveBeenCalled()
    // The list is read once for all three.
    expect(reads()).toHaveLength(1)
  })

  it('answers a page the build did not write with a fatal 404, asking Drupal nothing', async () => {
    const get = vi.spyOn(store(), 'get')
    await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 404, statusMessage: 'Not Found', fatal: true })
    expect(get).not.toHaveBeenCalled()
    expect(loadPayload).toHaveBeenCalledWith('/never-built')
  })

  it('resolves a page the build wrote whose payload held no route through Drupal, and keeps Drupal\'s error for it', async () => {
    const get = vi.spyOn(store(), 'get').mockResolvedValue({ error: { statusCode: 503, message: 'Out of reach.' } } as never)
    await expect(run('/en/about/')).rejects.toMatchObject({ statusCode: 503 })
    expect(get).toHaveBeenCalledWith('/en/about/')
  })

  describe('with static.hybrid', () => {
    beforeEach(() => {
      druxt().staticHybrid = true
    })

    it('asks Drupal about a page the build did not write, and renders the route Drupal resolves', async () => {
      const get = vi.spyOn(store(), 'get').mockResolvedValue({ route: { label: 'Live' } } as never)
      expect(await run('/never-built')).toBeUndefined()
      expect(get).toHaveBeenCalledWith('/never-built')
    })

    it('answers 404 for such a page when Drupal answers a 5xx, as the page does not exist here', async () => {
      for (const statusCode of [500, 503]) {
        vi.spyOn(store(), 'get').mockResolvedValue({ error: { statusCode, message: 'Out of reach.' } } as never)
        await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 404, statusMessage: 'Not Found', message: 'Not Found', fatal: true })
      }
    })

    it('keeps Drupal\'s own answer below 500 for such a page, and its redirect', async () => {
      vi.spyOn(store(), 'get').mockResolvedValue({ error: { statusCode: 403, message: 'Forbidden.' } } as never)
      await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 403 })
      vi.spyOn(store(), 'get').mockResolvedValue({ redirect: { to: '/en/about', status: 301 } } as never)
      expect(await run('/never-built')).toBe('/en/about')
    })
  })
})
