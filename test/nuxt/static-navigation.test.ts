// The static mode's acceptance, in the browser's half: a static build's pages navigate with no backend.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, reactive, ref, shallowReactive, shallowRef } from 'vue'
import type { Component } from 'vue'
import { parsePayload } from '#app/composables/payload'
import { clearNuxtData, useNuxtApp, useRuntimeConfig } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import DruxtRouterComponent from '../../packages/router/src/runtime/components/DruxtRouter'
import middleware from '../../packages/router/src/runtime/middleware/router'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import DruxtRouterEntityComponent from '../../packages/entity/src/runtime/components/DruxtRouterEntity'
// The real payloads `nuxt generate` wrote for the generate fixture's two pages, against the example backend. The
// standalone generate test checks they still match what the build writes.
import frontPayload from '../__fixtures__/static/front.payload.json?raw'
import recipePayload from '../__fixtures__/static/recipe.payload.json?raw'
// The prerender manifest the same build wrote, which the static host serves as a file.
import manifest from '../__fixtures__/static/prerender.json'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

const RECIPE = '/en/recipes/borscht-with-pork-ribs'
const PAYLOADS: Record<string, string> = { '/': frontPayload, [RECIPE]: recipePayload }

// The target page's `_payload.json`, as a static host serves it.
const { loadPayload } = vi.hoisted(() => ({ loadPayload: vi.fn(async (_path: string): Promise<unknown> => null) }))
mockNuxtImport('loadPayload', () => loadPayload)

const fetch = vi.fn(async () => {
  throw new Error('The backend is gone: this is a static build.')
})

beforeAll(() => {
  // Nuxt's revivers for its own payload types, which its revive plugin registers in the browser.
  const revivers = (useNuxtApp() as unknown as { _payloadRevivers: Record<string, (value: unknown) => unknown> })._payloadRevivers
  Object.assign(revivers, {
    ShallowReactive: (value: object) => shallowReactive(value),
    Reactive: (value: object) => reactive(value),
    Ref: (value: unknown) => ref(value),
    ShallowRef: (value: unknown) => shallowRef(value),
    EmptyRef: (value: string) => ref(value === '_' ? undefined : value === '0n' ? BigInt(0) : JSON.parse(value)),
    EmptyShallowRef: (value: string) => shallowRef(value === '_' ? undefined : value === '0n' ? BigInt(0) : JSON.parse(value)),
  })
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
  app.component('DruxtRouterEntity', DruxtRouterEntityComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  loadPayload.mockImplementation(async (path: string) => (PAYLOADS[path] ? parsePayload(PAYLOADS[path]!) : null))
  fetch.mockClear()
  vi.stubGlobal('fetch', fetch)
})

afterEach(() => vi.restoreAllMocks())

/**
 * A client navigation on the static build: the route middleware resolves the route, and Nuxt puts the page's loaded
 * payload where its data is read from on navigation, then the page renders.
 *
 * @param path - The page's path.
 * @param langcode - The page's language prefix, from its route.
 */
const navigate = async (path: string, langcode?: string) => {
  const to = { path, fullPath: path } as Parameters<typeof middleware>[0]
  expect(await middleware(to, to)).toBeUndefined()
  const payload = await loadPayload(path) as { data: Record<string, unknown> }
  Object.assign(useNuxtApp().static.data, payload.data)
  return mountSuspended(defineComponent({
    setup: () => () => h(DruxtRouterComponent as Component, { path, ...(langcode ? { langcode } : {}) }),
  }))
}

describe('a static build\'s client navigation', () => {
  it('moves to a prerendered entity page and back with no backend, rendering the entity\'s fields', async () => {
    const recipe = await navigate(RECIPE, 'en')
    await settle(() => expect(recipe.find('.druxt-field__item--field-ingredients').exists()).toBe(true))
    expect(recipe.text()).toContain('pork ribs')
    expect(useDruxtRouterStore(useNuxtApp().$pinia).route.label).toBe('Borscht with pork ribs')
    recipe.unmount()

    const front = await navigate('/')
    await settle()
    expect(useDruxtRouterStore(useNuxtApp().$pinia).route.isHomePath).toBe(true)
    front.unmount()

    // Back: the store holds the route now, and the page's payload its data.
    loadPayload.mockClear()
    const again = await navigate(RECIPE, 'en')
    await settle(() => expect(again.find('.druxt-field__item--field-ingredients').exists()).toBe(true))
    expect(fetch).not.toHaveBeenCalled()
  })
})

// The static mode's manifest: the browser learns from the build, never from Drupal, which pages exist.
describe('a static build\'s client navigation, on its prerender manifest', () => {
  // The site serves the manifest as a file: every request to Drupal still fails.
  const site = vi.fn(async (input: string) => {
    if (String(input).endsWith('/api/_druxt/prerender.json')) return new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/json' } })
    throw new Error('The backend is gone: this is a static build.')
  })
  const druxt = () => useRuntimeConfig().public.druxt as { staticBuild?: boolean, staticHybrid?: boolean }

  beforeEach(() => {
    druxt().staticBuild = true
    site.mockClear()
    vi.stubGlobal('fetch', site)
  })
  afterEach(() => {
    delete druxt().staticBuild
    delete druxt().staticHybrid
  })

  const backend = () => site.mock.calls.filter(([input]) => !String(input).endsWith('/api/_druxt/prerender.json'))
  // As Nuxt runs a route middleware: its redirect is returned, and its abort thrown.
  const run = async (path: string) => {
    const nuxtApp = useNuxtApp() as unknown as { _processingMiddleware?: boolean }
    const to = { path, fullPath: path } as Parameters<typeof middleware>[0]
    nuxtApp._processingMiddleware = true
    try {
      return await middleware(to, to)
    } finally {
      nuxtApp._processingMiddleware = false
    }
  }

  it('follows a redirect page the build wrote, such as the front page\'s alias, with no backend', async () => {
    expect(await run('/node')).toBe('/en')
    expect(backend()).toEqual([])
  })

  it('answers a page the build did not generate with a fatal 404 and asks Drupal nothing: the manifest decides', async () => {
    const get = vi.spyOn(useDruxtRouterStore(useNuxtApp().$pinia), 'get')
    await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 404, statusMessage: 'Not Found', fatal: true })
    expect(get).not.toHaveBeenCalled()
    expect(backend()).toEqual([])
  })

  it('asks Drupal about a page the build did not generate with static.hybrid, and answers 404 when Drupal is out of reach', async () => {
    druxt().staticHybrid = true
    const get = vi.spyOn(useDruxtRouterStore(useNuxtApp().$pinia), 'get')
    await expect(run('/never-built')).rejects.toMatchObject({ statusCode: 404, statusMessage: 'Not Found', fatal: true })
    expect(get).toHaveBeenCalledWith('/never-built')
  })

  it('keeps the backend error for a page the build generated whose route did not load', async () => {
    loadPayload.mockImplementation(async () => null)
    await expect(run('/en')).rejects.toMatchObject({ statusCode: 500 })
  })
})
