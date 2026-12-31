import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineAsyncComponent, defineComponent, h, ref, useModel } from 'vue'
import type { Component, Ref } from 'vue'
import { injectHead, useHead, useNuxtApp, useRequestURL, useRouter, useRuntimeConfig, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { missingWrappers } from '@druxt/core/devel'
import { useDruxtStore } from '@druxt/core/store'
import { DruxtRouterComponent, druxtRouterEntityProps, druxtRouterProps, useDruxtRouter, useDruxtRouterEntity, useDruxtRouterStore } from '@druxt/router/runtime'
import { BASE_URL, drupal, homeRoute, index, json, pageRoute, recetaRoute, recipeRoute, requested, SECOND_RECIPE, translatePath } from '../unit/fake-drupal'
import { renderTemplate, validateTemplateRequest } from '../../packages/core/src/runtime/utils/template'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'

enableAutoUnmount(afterEach)

// Nested, so mountSuspended() does not rename DruxtRouter and its wrapper names keep their prefix.
const DruxtRouter = nest(DruxtRouterComponent)

// The head inputs the mounted components registered, and the canonical link among them.
type HeadInput = { title?: string, link?: { rel?: string, href?: string }[] }
const headInput = () => [...injectHead().entries.values()].map((e) => e.input as HeadInput)
const canonicalHref = () => headInput().flatMap((i) => i.link || []).find((l) => l.rel === 'canonical')?.href

// The wrapper names a DruxtRouter with no wrapper reported to the development tools.
const candidates = () => [...missingWrappers.values()].find((e) => e.component === 'DruxtRouter')?.options

// The store outlives each test, so each starts with no cached routes.
const site = (routes: Parameters<typeof drupal>[0] = {}) => {
  useDruxtRouterStore().flushRoutes()
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index(),
    'GET /router/translate-path?path=/': translatePath(homeRoute),
    'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
    'GET /router/translate-path?path=/es/receta': translatePath(recetaRoute),
    'GET /es/jsonapi': index('/es'),
    'GET /router/translate-path?path=/missing': translatePath({ message: 'Unable to resolve path /missing.', details: 'None of the available methods were able to find a match for this path.' }, 404),
    ...routes,
  }).fetch)
}

// @druxt/views registers a default DruxtRouterView. These tests are about a views route with no wrapper of its own,
// so the default is taken out of the app for this file.
beforeAll(() => {
  delete (useNuxtApp().vueApp._context.components as Record<string, unknown>).DruxtRouterView
})

describe('DruxtRouter', () => {
  it('resolves the current route and renders the most specific wrapper', async () => {
    site()
    await useRouter().push('/')
    const wrapper = await mountSuspended(DruxtRouter, {
      global: { components: { DruxtRouterViewFront: defineComponent({ props: { route: Object }, setup: (p) => () => h('h1', (p.route as { label: string }).label) }) } },
    })
    await settle(() => expect(wrapper.find('h1').text()).toBe('Home'))
    expect(useDruxtRouterStore().route.label).toBe('Home')
  })

  it('builds the entity route\'s wrapper names, with the not-front variant', async () => {
    site()
    await mountSuspended(DruxtRouter, { props: { path: '/node/1' } })
    await settle(() => expect(candidates()).toEqual(['DruxtRouterEntityNotFront', 'DruxtRouterEntity', 'DruxtRouterDefault']))
  })

  it('adds the langcode variants, most specific first', async () => {
    site()
    await mountSuspended(DruxtRouter, { props: { path: '/', langcode: 'en' } })
    await settle(() => expect(candidates()).toEqual(['DruxtRouterViewFrontEn', 'DruxtRouterViewEn', 'DruxtRouterViewFront', 'DruxtRouterDefaultEn', 'DruxtRouterView', 'DruxtRouterDefault']))
  })

  // In development, the tools can write a wrapper for a route that has none. It starts from what the router gives.
  it('gives the development template tool a wrapper that declares druxtRouterProps and shows the path and the route', async () => {
    site()
    await mountSuspended(DruxtRouter, { props: { path: '/node/1' } })
    await settle(() => expect(candidates()).toContain('DruxtRouterEntity'))
    const { props, slots, template } = [...missingWrappers.values()].find((e) => e.component === 'DruxtRouter')!
    expect(template).toEqual({ debug: '{ path, route }', from: '@druxt/router/runtime', props: 'druxtRouterProps' })
    expect(props).toEqual(['langcode', 'path', 'route', 'modelValue'])

    const source = renderTemplate(validateTemplateRequest({ component: 'DruxtRouter', name: 'DruxtRouterEntity', props, slots, template }))
    expect(source).toContain('import { druxtRouterProps } from \'@druxt/router/runtime\'')
    expect(source).toContain('defineProps(druxtRouterProps)')
    expect(source).toContain('<DruxtDebug :json="{ path, route }" />')
  })

  it('renders a route error in its default slot', async () => {
    site()
    const wrapper = await mountSuspended(DruxtRouter, {
      props: { path: '/missing' },
      global: { components: { DruxtRouterError: defineComponent({ setup: (_p, { slots }) => () => h('div', slots.default?.()) }) } },
    })
    await settle(() => expect(wrapper.find('h1').text()).toBe('Error 404'))
    expect(wrapper.find('p').text()).toBe('Unable to resolve path /missing.')
  })

  it('takes a v-model route without asking Drupal', async () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index() })
    vi.stubGlobal('fetch', fetch)
    await mountSuspended(DruxtRouter, { props: { modelValue: { type: 'views', component: 'druxt-view', label: 'Given', props: {}, isHomePath: false } } })
    await settle(() => expect(candidates()?.[0]).toBe('DruxtRouterViewNotFront'))
    expect(calls.filter((c) => c.url.includes('translate-path'))).toHaveLength(0)
  })

  it('renders a new v-model route from the parent without asking Drupal', async () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index() })
    vi.stubGlobal('fetch', fetch)
    const wrapper = await mountSuspended(DruxtRouter, { props: { modelValue: { type: 'views', component: 'druxt-view', label: 'Given', props: {}, isHomePath: false } } })
    await settle(() => expect(candidates()?.[0]).toBe('DruxtRouterViewNotFront'))
    await wrapper.setProps({ modelValue: { type: 'entity', component: 'druxt-entity', label: 'Next', props: {}, isHomePath: true } })
    await settle(() => expect(candidates()?.[0]).toBe('DruxtRouterEntityFront'))
    expect(calls.filter((c) => c.url.includes('translate-path'))).toHaveLength(0)
  })

  it('fetches again when the path prop changes', async () => {
    site()
    const wrapper = await mountSuspended(DruxtRouter, { props: { path: '/' } })
    await settle(() => expect(useDruxtRouterStore().routes['/']).toBeDefined())
    await wrapper.setProps({ path: '/node/1' })
    await settle(() => expect(useDruxtRouterStore().routes['/node/1']).toBeDefined())
    await settle(() => expect(candidates()?.[0]).toBe('DruxtRouterEntityNotFront'))
    // The data key follows the path, so a later run never writes under the first page's key.
    const keys = payloadKeys()
    expect(keys.some((k) => k.startsWith('druxt:DruxtRouter:/node/1'))).toBe(true)
    expect(keys.some((k) => k.startsWith('druxt:DruxtRouter:/:') || k === 'druxt:DruxtRouter:/')).toBe(false)
  })

  // The visitor leaves a slow page for another, and Drupal answers for the first one last.
  it('leaves the active route alone when a lookup answers after the path changed', async () => {
    useDruxtRouterStore().flushRoutes()
    const { fetch } = drupal({
      'GET /jsonapi': index(),
      'GET /router/translate-path?path=/': translatePath(homeRoute),
      'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
    })
    let answer = () => {}
    const held = new Promise<void>((resolve) => { answer = resolve })
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      if (decodeURIComponent(String(args[0])).endsWith('path=/node/1')) await held
      return fetch(...args)
    })
    await useRouter().push('/')
    const value = ref<unknown>()
    const path = ref('/node/1')
    // Its own name, so the wrapper is this test's.
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: defineComponent({ render: () => h('i') }), DruxtRouterView: defineComponent({ render: () => h('b') }) } }) as Component
    const mounted = mountSuspended(defineComponent({
      setup: () => () => h(Router, { 'path': path.value, 'modelValue': value.value, 'onUpdate:modelValue': (next: unknown) => { value.value = next } }),
    }))
    await settle()
    path.value = '/'
    await settle(() => expect((value.value as { label?: string } | undefined)?.label).toBe('Home'))
    answer()
    await mounted
    await settle()
    expect((value.value as { label?: string }).label).toBe('Home')
    expect(useDruxtRouterStore().route.label).toBe('Home')
  })

  // The lookup for a path is one run, whatever the query. An address that gains a query while Drupal answers is
  // still the page the lookup was for.
  it('makes the route active when the address gains a query while its lookup is out', async () => {
    useDruxtRouterStore().flushRoutes()
    const { fetch } = drupal({
      'GET /jsonapi': index(),
      'GET /router/translate-path?path=/': translatePath(homeRoute),
      'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
    })
    let answer = () => {}
    const held = new Promise<void>((resolve) => { answer = resolve })
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      if (decodeURIComponent(String(args[0])).endsWith('path=/node/1')) await held
      return fetch(...args)
    })
    // The app has no page for a Drupal path, so one that matches any path stands in for it.
    matchAnyPath()
    const router = useRouter()
    await router.push('/')
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: defineComponent({ props: druxtRouterProps, setup: (p) => () => h('i', `${p.path}|${p.route?.label}`) }), DruxtRouterView: defineComponent({ render: () => h('b') }) } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Router) }))
    await settle(() => expect(useDruxtRouterStore().route.label).toBe('Home'))
    await router.push('/node/1')
    await settle()
    await router.replace('/node/1?utm_source=newsletter')
    await settle()
    answer()
    await settle(() => expect(wrapper.find('i').text()).toBe('/node/1?utm_source=newsletter|Borscht'))
    expect(useDruxtRouterStore().route.label).toBe('Borscht')
  })

  // The parent sets a second route while the wrapper of its first one loads.
  it('renders the route a parent gives while the wrapper of its first route loads', async () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index() })
    vi.stubGlobal('fetch', fetch)
    const label = (name: string) => defineComponent({ props: { route: { type: Object, default: undefined } }, setup: (p) => () => h('h1', `${name}: ${(p.route as { label?: string } | undefined)?.label}`) })
    let load = () => {}
    const slow = defineAsyncComponent(() => new Promise<Component>((resolve) => { load = () => resolve(label('View')) }))
    const given = (component: string, text: string) => ({ type: 'entity', component, label: text, props: {}, isHomePath: false })
    const value = ref<unknown>(given('druxt-view', 'First'))
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: label('Entity'), DruxtRouterView: slow } }) as Component
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Router, { 'modelValue': value.value, 'onUpdate:modelValue': (next: unknown) => { value.value = next } }),
    }))
    await settle()
    value.value = given('druxt-entity', 'Second')
    await settle()
    load()
    await settle(() => expect(wrapper.find('h1').exists()).toBe(true))
    await settle()
    expect(wrapper.find('h1').text()).toBe('Entity: Second')
    expect((value.value as { label: string }).label).toBe('Second')
    expect(calls.filter((c) => c.url.includes('translate-path'))).toHaveLength(0)
  })

  it('gives two routers at one path, each given its own route, their own data', async () => {
    vi.stubGlobal('fetch', drupal({ 'GET /jsonapi': index() }).fetch)
    const Label = defineComponent({ props: { route: { type: Object, default: undefined } }, setup: (p) => () => h('h1', (p.route as { label?: string } | undefined)?.label ?? 'none') })
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: Label } }) as Component
    const given = (label: string) => ({ type: 'entity', component: 'druxt-entity', label, props: {}, isHomePath: false })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Router, { modelValue: given('First') }), h(Router, { modelValue: given('Second') })]),
    }))
    await settle()
    expect(wrapper.findAll('h1').map((heading) => heading.text())).toEqual(['First', 'Second'])
  })

  // The server's router resolved the route and set the parent's model, which the payload restores. It is not a given
  // route, so the browser reads the server's data under the key the server used.
  it('keeps the shared data key at hydration, when the parent\'s model holds the route the server resolved', async () => {
    site()
    const nuxtApp = useNuxtApp()
    const restored = { type: 'entity', component: 'druxt-entity', label: 'Restored', props: {}, isHomePath: false }
    const keysOf = async (props: Record<string, unknown>) => {
      for (const key of payloadKeys().filter((key) => key.includes('DruxtRouter:/node/1'))) delete nuxtApp.payload.data[key]
      const wrapper = await mountSuspended(DruxtRouter, { props: { path: '/node/1', ...props } })
      await settle(() => expect(payloadKeys().some((key) => key.includes('DruxtRouter:/node/1'))).toBe(true))
      wrapper.unmount()
      return payloadKeys().filter((key) => key.includes('DruxtRouter:/node/1'))
    }

    const shared = await keysOf({})
    // Outside hydration, a route in the model is the parent's own, and its data is under the instance's key.
    expect(await keysOf({ modelValue: restored })).not.toEqual(shared)

    nuxtApp.isHydrating = true
    try {
      expect(await keysOf({ modelValue: restored })).toEqual(shared)
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  // The payload restores the parent's model as a copy of the route the server resolved. That is the server's own
  // route, not one the parent gave, so a new path is looked up as on any other page.
  it('looks a new path up after hydration, when the parent\'s model holds the route the server resolved', async () => {
    site()
    const nuxtApp = useNuxtApp()
    await useRouter().push('/')
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: defineComponent({ render: () => h('i') }), DruxtRouterView: defineComponent({ render: () => h('b') }) } }) as Component
    const label = (route: unknown) => (route as { label?: string } | undefined)?.label
    const bound = (path: { value: string }, value: { value: unknown }) => defineComponent({
      setup: () => () => h(Router, { 'path': path.value, 'modelValue': value.value, 'onUpdate:modelValue': (next: unknown) => { value.value = next } }),
    })

    // The server's render: the router resolves the path and sets the parent's model.
    const resolved = ref<unknown>()
    const server = await mountSuspended(bound(ref('/node/1'), resolved))
    await settle(() => expect(label(resolved.value)).toBeTruthy())
    expect(label(resolved.value)).not.toBe('Home')
    server.unmount()

    // The browser: a copy of the model, as `useState()` restores one from the payload.
    const value = ref<unknown>(JSON.parse(JSON.stringify(resolved.value)))
    const path = ref('/node/1')
    nuxtApp.isHydrating = true
    try {
      await mountSuspended(bound(path, value))
      await settle()
    } finally {
      nuxtApp.isHydrating = false
    }
    path.value = '/'
    await settle(() => expect(label(value.value)).toBe('Home'))
  })

  // Hydration is still pending when a parent's own code runs, such as in `onMounted`. A route it gives then is a
  // given route, as it is after hydration: only the copy the payload restored is the server's own.
  it('keeps a route the parent gives while hydration is pending', async () => {
    site()
    const nuxtApp = useNuxtApp()
    await useRouter().push('/')
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: defineComponent({ render: () => h('i') }), DruxtRouterView: defineComponent({ render: () => h('b') }) } }) as Component
    const label = (route: unknown) => (route as { label?: string } | undefined)?.label
    const bound = (value: { value: unknown }) => defineComponent({
      setup: () => () => h(Router, { 'path': '/node/1', 'modelValue': value.value, 'onUpdate:modelValue': (next: unknown) => { value.value = next } }),
    })

    // The server's render, then the browser's copy of the model, as `useState()` restores one from the payload.
    const resolved = ref<unknown>()
    const server = await mountSuspended(bound(resolved))
    await settle(() => expect(label(resolved.value)).toBeTruthy())
    server.unmount()
    const value = ref<unknown>(JSON.parse(JSON.stringify(resolved.value)))

    nuxtApp.isHydrating = true
    try {
      await mountSuspended(bound(value))
      await settle()
      value.value = { type: 'entity', component: 'druxt-entity', label: 'Given', props: {}, isHomePath: false }
      await settle()
      expect(label(value.value)).toBe('Given')
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  it('resolves its route again when the routes are flushed, as a cache clear does, and not for a route it was given', async () => {
    site()
    const fetch = vi.fn(globalThis.fetch)
    vi.stubGlobal('fetch', fetch)
    const lookups = () => fetch.mock.calls.filter(([input]) => String(input).includes('translate-path')).length

    await mountSuspended(DruxtRouter, { props: { path: '/node/1' } })
    await settle(() => expect(useDruxtRouterStore().routes['/node/1']).toBeDefined())
    const first = lookups()

    useDruxtRouterStore().flushRoutes()
    await settle(() => expect(lookups()).toBe(first + 1))
    await settle(() => expect(useDruxtRouterStore().routes['/node/1']).toBeDefined())

    // A flush of another path leaves it alone.
    useDruxtRouterStore().flushRoutes({ path: '/' })
    await settle()
    expect(lookups()).toBe(first + 1)

    await mountSuspended(DruxtRouter, { props: { modelValue: { type: 'views', component: 'druxt-view', label: 'Given', props: {}, isHomePath: false } } })
    await settle()
    const given = lookups()
    useDruxtRouterStore().flushRoutes()
    await settle()
    // The first router reads again. The one given its route reads nothing.
    expect(lookups()).toBe(given + 1)
  })

  // A `path` with no leading slash can be any text, one named after a member every object inherits too. The store
  // holds such a route only once it is resolved.
  it.each(['constructor', 'toString', 'valueOf'])('resolves the path %s, and resolves it again when the routes are flushed', async (path) => {
    site()
    const routes = drupal({ 'GET /jsonapi': index(), [`GET /router/translate-path?path=${path}`]: translatePath(recipeRoute) }).fetch
    const fetch = vi.fn(routes as typeof globalThis.fetch)
    vi.stubGlobal('fetch', fetch)
    const lookups = () => fetch.mock.calls.filter(([input]) => String(input).includes('translate-path')).length

    await mountSuspended(DruxtRouter, { props: { path } })
    await settle(() => expect(Object.hasOwn(useDruxtRouterStore().routes, path)).toBe(true))
    expect(useDruxtRouterStore().routes[path]).toMatchObject({ label: 'Borscht' })
    const first = lookups()
    expect(first).toBe(1)

    useDruxtRouterStore().flushRoutes()
    await settle(() => expect(lookups()).toBe(first + 1))
  })

  // The error is the read's own. Reading again would ask for the same wrapper, and fail the same way.
  it('reads its route once when its wrapper fails to load', async () => {
    site()
    const fetch = vi.fn(globalThis.fetch)
    vi.stubGlobal('fetch', fetch)
    const load = vi.fn(() => Promise.reject(new Error('The wrapper failed to load.')))
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: defineAsyncComponent(load) } }) as Component
    await mountSuspended(defineComponent({ setup: () => () => h(Router, { path: '/node/1' }) }))
    await settle(() => expect(load).toHaveBeenCalled())
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls.filter(([input]) => String(input).includes('translate-path'))).toHaveLength(1)
  })

  // A lookup takes time, and the store or the path can change before Drupal answers.
  describe('while a lookup is out', () => {
    // A Drupal that numbers its answers for the recipe's path, so a test can tell which answer is on the page.
    const numbered = () => {
      useDruxtRouterStore().flushRoutes()
      let answers = 0
      vi.stubGlobal('fetch', drupal({
        'GET /jsonapi': index(),
        'GET /router/translate-path?path=/': translatePath(homeRoute),
        'GET /router/translate-path?path=/node/1': () => json({ ...recipeRoute, label: `Borscht ${++answers}` }),
        'GET /router/translate-path?path=/es/receta': translatePath({ ...recetaRoute, label: 'Receta' }),
      }).fetch)
    }

    // Counts the lookups of a path as they start. A lookup that starts after `hold(path)` waits until it is released.
    const lookups = () => {
      const inner = globalThis.fetch
      const gates = new Map<string, Promise<void>>()
      const asked = (input: unknown): string => decodeURIComponent(String(input)).split('translate-path?path=')[1] || ''
      const fetch = vi.fn(async (...args: Parameters<typeof inner>) => {
        await gates.get(asked(args[0]))
        return inner(...args)
      })
      vi.stubGlobal('fetch', fetch)
      return {
        count: (path: string) => fetch.mock.calls.filter(([input]) => asked(input) === path).length,
        hold: (path: string) => {
          let release = () => {}
          gates.set(path, new Promise<void>((resolve) => { release = resolve }))
          return () => {
            gates.delete(path)
            release()
          }
        },
      }
    }

    // A router whose wrappers render the route's label. It is not awaited, so a test can act while it mounts.
    const mountAt = (path: Ref<string>) => {
      const Label = defineComponent({ props: druxtRouterProps, setup: (p) => () => h('i', p.route?.label) })
      const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: Label, DruxtRouterView: Label } }) as Component
      return mountSuspended(defineComponent({ setup: () => () => h(Router, { path: path.value }) }))
    }

    // The router is on the page before Drupal answers, as on a client navigation. It has no route to read yet.
    it('renders with no error before its route arrives, and nothing until it does', async () => {
      numbered()
      const { count, hold } = lookups()
      const release = hold('/node/1')
      const wrapper = await mountAt(ref('/node/1'))
      await settle(() => expect(count('/node/1')).toBe(1))
      await settle()
      expect(wrapper.find('i').exists()).toBe(false)
      expect(wrapper.text()).toBe('')

      release()
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 1'))
    })

    it('keeps its route on the page while it resolves again after a flush', async () => {
      numbered()
      const { count, hold } = lookups()
      const wrapper = await mountAt(ref('/node/1'))
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 1'))

      const release = hold('/node/1')
      useDruxtRouterStore().flushRoutes()
      await settle(() => expect(count('/node/1')).toBe(2))
      await settle()
      // Drupal has not answered yet, and the page is as it was.
      expect(wrapper.find('i').text()).toBe('Borscht 1')

      release()
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 2'))
      expect(useDruxtRouterStore().routes['/node/1']?.label).toBe('Borscht 2')
    })

    // 1.x noted any flush that happened while a route was fetched, and fetched again once that fetch settled. The
    // store keeps no answer asked for before a flush, so the router would show a route the store does not hold.
    it('resolves its route once more when the routes are flushed again while it resolves', async () => {
      numbered()
      const { count, hold } = lookups()
      const store = useDruxtRouterStore()
      const wrapper = await mountAt(ref('/node/1'))
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 1'))

      const release = hold('/node/1')
      store.flushRoutes()
      await settle(() => expect(count('/node/1')).toBe(2))
      // The held lookup started before this flush, so the store will not keep its answer.
      store.flushRoutes()
      release()

      await settle(() => expect(count('/node/1')).toBe(3))
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 3'))
      expect(store.routes['/node/1']?.label).toBe('Borscht 3')

      // The router still follows the store.
      store.flushRoutes()
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 4'))
      expect(count('/node/1')).toBe(4)
    })

    it('resolves its route again when the routes are flushed during its first lookup', async () => {
      numbered()
      const { count, hold } = lookups()
      const store = useDruxtRouterStore()
      const release = hold('/node/1')
      const mounted = mountAt(ref('/node/1'))
      await settle(() => expect(count('/node/1')).toBe(1))
      store.flushRoutes()
      release()

      const wrapper = await mounted
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 2'))
      expect(count('/node/1')).toBe(2)
      expect(store.routes['/node/1']?.label).toBe('Borscht 2')

      // The router follows the store from then on.
      store.flushRoutes()
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 3'))
    })

    it('shows the route another reader stored while it resolved again', async () => {
      numbered()
      const { count, hold } = lookups()
      const store = useDruxtRouterStore()
      const wrapper = await mountAt(ref('/node/1'))
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 1'))

      const release = hold('/node/1')
      store.flushRoutes()
      // Another component asks for the same path before the router's own read settles.
      const other = store.getRoute('/node/1')
      await settle(() => expect(count('/node/1')).toBe(2))
      release()

      expect((await other).label).toBe('Borscht 2')
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 2'))
      expect(store.routes['/node/1']?.label).toBe('Borscht 2')
      // The two shared the one request.
      await settle()
      expect(count('/node/1')).toBe(2)
    })

    // The visitor goes to a slow page, on to another, and back before the second one has loaded.
    it('shows a path\'s route when the path changes away and back while routes load', async () => {
      numbered()
      const { count, hold } = lookups()
      const store = useDruxtRouterStore()
      const path = ref('/es/receta')
      const wrapper = await mountAt(path)
      await settle(() => expect(wrapper.find('i').text()).toBe('Receta'))

      const answerRecipe = hold('/node/1')
      path.value = '/node/1'
      await settle(() => expect(count('/node/1')).toBe(1))
      const answerHome = hold('/')
      path.value = '/'
      await settle(() => expect(count('/')).toBe(1))

      // The recipe's answer arrives while the router is on the front page. The store keeps it, and the page does not
      // change.
      answerRecipe()
      await settle(() => expect(store.routes['/node/1']?.label).toBe('Borscht 1'))
      expect(wrapper.find('i').text()).toBe('Receta')

      // Back to the recipe, while the front page's lookup is still out.
      path.value = '/node/1'
      await settle(() => expect(wrapper.find('i').text()).toBe('Borscht 1'))
      answerHome()
      await settle(() => expect(store.routes['/']?.label).toBe('Home'))
      await settle()
      expect(wrapper.find('i').text()).toBe('Borscht 1')
      expect(count('/node/1')).toBe(1)
    })
  })

  it('sets the page title and a canonical link on this site, not on Drupal', async () => {
    site()
    await useRouter().push('/')
    await mountSuspended(DruxtRouter)
    await settle(() => {
      const input = headInput()
      expect(input.some((i) => i.title === 'Home')).toBe(true)
      const href = canonicalHref()
      // The site's one language has no prefix, so its front page is the root. Drupal resolved it to `/node`.
      expect(href).toBe(`${useRequestURL().origin}/`)
      expect(href).not.toContain('/node')
      expect(href).not.toContain(BASE_URL)
    })
  })

  // A wrapper sets its own head. A canonical link it sets takes the place of the router's, and the page has one.
  it('gives the page one canonical link, which a wrapper\'s own replaces', async () => {
    site()
    await useRouter().push('/')
    // The links in the document, as the browser has them.
    const canonicals = () => [...document.head.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute('href'))

    const plain = await mountSuspended(DruxtRouter)
    await settle(() => expect(canonicals()).toEqual([`${useRequestURL().origin}/`]))
    plain.unmount()

    const Wrapper = defineComponent({
      setup() {
        useHead({ link: [{ rel: 'canonical', href: 'https://example.com/the-wrapper-s-own' }] })
        return () => h('h1', 'Front')
      },
    })
    await mountSuspended(DruxtRouter, { global: { components: { DruxtRouterViewFront: Wrapper } } })
    await settle(() => expect(canonicals()).toEqual(['https://example.com/the-wrapper-s-own']))
  })

  // A router given another path is a part of the page, such as a teaser of another route. The page's head is the
  // page's own.
  it('sets no title and no canonical link for a path that is not the page\'s own', async () => {
    site()
    await useRouter().push('/')
    const before = headInput().length
    await mountSuspended(DruxtRouter, { props: { path: '/node/1' } })
    await settle(() => expect(payloadKeys().some((k) => k.startsWith('druxt:DruxtRouter:/node/1'))).toBe(true))
    const added = headInput().slice(before)
    expect(added.some((i) => i.title)).toBe(false)
    expect(added.some((i) => (i.link as unknown[] | undefined)?.length)).toBe(false)
  })

  it('sets the head for its own path when the path is given as a prop', async () => {
    site()
    await useRouter().push('/')
    await mountSuspended(DruxtRouter, { props: { path: '/' } })
    await settle(() => expect(headInput().some((i) => i.title === 'Home')).toBe(true))
  })

  // A template writes a path as text, and the address bar has it percent-encoded.
  it('is the page\'s own router for its path in another spelling', async () => {
    site({ 'GET /router/translate-path?path=/caf%25C3%25A9': translatePath({ ...recipeRoute, resolved: `${BASE_URL}/caf%C3%A9`, entity: { ...recipeRoute.entity, canonical: `${BASE_URL}/caf%C3%A9` } }) })
    const store = useDruxtRouterStore()
    await mountSuspended(DruxtRouter, { route: '/caf%C3%A9', props: { path: '/café' } })
    await settle(() => expect(store.route.label).toBe(recipeRoute.label))
    await settle(() => expect(canonicalHref()).toBe(`${useRequestURL().origin}/caf%C3%A9`))
  })

  it('holds siteUrl in the public config, empty by default, so the environment can set it', () => {
    const druxt = useRuntimeConfig().public.druxt as Record<string, unknown>
    expect('siteUrl' in druxt).toBe(true)
    expect(druxt.siteUrl).toBe('')
  })

  it('builds the canonical link from druxt.siteUrl when it is set', async () => {
    site()
    // The settings view resolves from the config and Drupal's tier, and a config key left empty does not hide Drupal's value.
    const tier = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    tier.value = { siteUrl: 'https://example.test' }
    try {
      await useRouter().push('/')
      await mountSuspended(DruxtRouter)
      await settle(() => expect(canonicalHref()).toBe('https://example.test/'))
    }
    finally {
      tier.value = {}
    }
  })

  it('keeps the app baseURL in the canonical link', async () => {
    site()
    const app = useRuntimeConfig().app as { baseURL: string }
    const original = app.baseURL
    app.baseURL = '/app/'
    try {
      await useRouter().push('/')
      await mountSuspended(DruxtRouter)
      await settle(() => expect(canonicalHref()).toBe(`${useRequestURL().origin}/app/`))
    }
    finally {
      app.baseURL = original
    }
  })

  it('does not warn about siteUrl when it is set', async () => {
    site()
    // The settings view resolves from the config and Drupal's tier, and a config key left empty does not hide Drupal's value.
    const tier = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    tier.value = { siteUrl: 'https://example.test' }
    const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn')
    try {
      await useRouter().push('/')
      await mountSuspended(DruxtRouter)
      expect(warn.mock.calls.some((c) => String(c[0]).includes('siteUrl'))).toBe(false)
    }
    finally {
      tier.value = {}
      warn.mockRestore()
    }
  })

  it('emits no canonical link when router.canonical is false', async () => {
    site()
    const tier = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    tier.value = { router: { canonical: false } }
    try {
      await useRouter().push('/')
      await mountSuspended(DruxtRouter)
      await settle(() => expect(headInput().some((i) => i.title === 'Home')).toBe(true))
      expect(canonicalHref()).toBeUndefined()
    }
    finally {
      tier.value = {}
    }
  })

  it('makes a cached route active when the Vue route changes to it', async () => {
    site()
    const store = useDruxtRouterStore()
    matchAnyPath()
    await useRouter().push('/')
    await mountSuspended(DruxtRouter)
    await settle(() => expect(store.route.label).toBe('Home'))
    await store.getRoute('/node/1')
    await useRouter().push('/node/1')
    await settle(() => expect(store.route.label).toBe('Borscht'))
    // A query on the path is the same cached route.
    await useRouter().push('/')
    await settle(() => expect(store.route.label).toBe('Home'))
    await useRouter().push('/node/1?page=2')
    expect(store.route.label).toBe('Borscht')
  })

  it('passes the route\'s langcode to its wrapper', async () => {
    site()
    // The app has no wildcard pages, so the test adds the Spanish one the module registers, with its langcode in the meta.
    const router = useRouter()
    if (!router.hasRoute('druxt-router-test__es')) router.addRoute({ name: 'druxt-router-test__es', path: '/es/:slug(.*)*', component: { render: () => null }, meta: { langcode: 'es' } })
    const seen: (string | undefined)[] = []
    await mountSuspended(DruxtRouter, {
      route: '/es/receta',
      global: { components: { DruxtRouterEntity: defineComponent({ props: druxtRouterProps, setup: (p) => { seen.push(p.langcode); return () => null } }) } },
    })
    await settle(() => expect(seen).toContain('es'))
  })

  it('gives an unprefixed route\'s wrapper no langcode, so its entity loads from the unprefixed JSON:API', async () => {
    useDruxtRouterStore().flushRoutes()
    const page = { data: { type: 'node--page', id: pageRoute.entity.uuid, attributes: { title: 'About' } } }
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--page']),
      'GET /router/translate-path?path=/about': translatePath(pageRoute),
      [`GET /jsonapi/node/page/${pageRoute.entity.uuid}`]: page,
    })
    vi.stubGlobal('fetch', fetch)
    const seen: (string | undefined)[] = []
    const Wrapper = defineComponent({
      props: druxtRouterProps,
      setup(props) {
        seen.push(props.langcode)
        const route = () => (props.route.props || {}) as Record<string, string>
        const { entity } = useDruxtRouterEntity(() => ({ type: route().type!, uuid: route().uuid!, langcode: props.langcode }))
        return () => h('h1', entity.value ? (entity.value.attributes as { title: string }).title : '')
      },
    })
    const wrapper = await mountSuspended(DruxtRouter, { props: { path: '/about' }, global: { components: { DruxtRouterEntity: Wrapper } } })
    await settle(() => expect(wrapper.find('h1').text()).toBe('About'))
    expect(useDruxtRouterStore().routes['/about']?.props).toMatchObject({ langcode: 'en' })
    expect(seen).toEqual([undefined])
    expect(requested(calls)).toContain(`GET /jsonapi/node/page/${pageRoute.entity.uuid}`)
    expect(calls.some((c) => c.url.includes('/en/jsonapi'))).toBe(false)
  })

  describe('hydration', () => {
    // A wrapper on Vue's model, recording the model it saw on its first render.
    const firsts: unknown[] = []
    const ModelWrapper = defineComponent({
      props: { route: { type: Object, default: undefined }, modelValue: { type: Object, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        firsts.push(model.value)
        return () => h('h1', (model.value as { label?: string } | undefined)?.label ?? 'none')
      },
    })
    // DruxtRouter with the wrapper as its own: a global registration would answer the file's other tests.
    const Router = nest(defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: ModelWrapper } }) as Component)
    const stored = { type: 'entity', component: 'druxt-entity', isHomePath: false, label: 'Borscht', resolvedPath: '/node/1', props: { type: 'node--recipe', uuid: recipeRoute.entity.uuid } }

    /**
     * Mounts the router as hydration does, from the payload the server left for /node/1.
     *
     * @param path - The address the browser has, which can carry a query or a fragment the server never rendered.
     */
    const hydrate = async (path = '/node/1') => {
      firsts.length = 0
      const nuxtApp = useNuxtApp()
      for (const key of payloadKeys().filter((key) => key.includes('DruxtRouter:/node/1'))) delete nuxtApp.payload.data[key]
      nuxtApp.payload.data['druxt:DruxtRouter:/node/1:wrapper'] = {
        is: 'DruxtRouterEntity', options: ['DruxtRouterEntity'], settings: {}, wrapperProps: ['route', 'modelValue'], listens: true, state: { route: stored },
      }
      nuxtApp.isHydrating = true
      try {
        const wrapper = await mountSuspended(Router, { props: { path } })
        await settle()
        return wrapper
      } finally {
        nuxtApp.isHydrating = false
      }
    }

    it('hands a wrapper on defineModel() the restored route on its first render, without a request', async () => {
      useDruxtRouterStore().flushRoutes()
      const { fetch, calls } = drupal({ 'GET /jsonapi': index() })
      vi.stubGlobal('fetch', fetch)
      const wrapper = await hydrate()
      expect(firsts[0]).toMatchObject({ label: 'Borscht' })
      expect(wrapper.find('h1').text()).toBe('Borscht')
      expect(calls).toHaveLength(0)
    })

    // The browser never sends a fragment to the server, and a cached or generated page answers for every query. So
    // the server's data is under the path alone, and the browser must look for it there.
    it.each([
      ['a fragment', '/node/1#edit'],
      ['a query', '/node/1?utm_source=newsletter'],
      ['a query and a fragment', '/node/1?page=2#comments'],
      ['a trailing slash', '/node/1/'],
    ])('restores the server\'s route for an address with %s, without a request', async (_label, path) => {
      useDruxtRouterStore().flushRoutes()
      const { fetch, calls } = drupal({ 'GET /jsonapi': index() })
      vi.stubGlobal('fetch', fetch)
      const wrapper = await hydrate(path)
      expect(firsts[0]).toMatchObject({ label: 'Borscht' })
      expect(wrapper.find('h1').text()).toBe('Borscht')
      expect(calls).toHaveLength(0)
    })

    it('still fetches on a path change after hydration: the restored route counts as fetched, not given', async () => {
      useDruxtRouterStore().flushRoutes()
      const { fetch, calls } = drupal({ 'GET /jsonapi': index(), 'GET /router/translate-path?path=/': translatePath(homeRoute) })
      vi.stubGlobal('fetch', fetch)
      const wrapper = await hydrate()
      expect(calls).toHaveLength(0)
      await wrapper.setProps({ path: '/' })
      await settle(() => expect(requested(calls)).toContain('GET /router/translate-path?path=/'))
      await settle(() => expect(useDruxtRouterStore().routes['/']?.label).toBe('Home'))
    })
  })

  describe('bound to a parent\'s v-model', () => {
    const firsts: unknown[] = []
    const ModelWrapper = defineComponent({
      props: { route: { type: Object, default: undefined }, modelValue: { type: Object, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        firsts.push(model.value)
        return () => h('h1', (model.value as { label?: string } | undefined)?.label ?? 'none')
      },
    })
    // Rendered by a parent, not by mountSuspended(), so the parent's bindings are its own and the module keeps its name.
    const Router = defineComponent({ ...DruxtRouterComponent, components: { DruxtRouterEntity: ModelWrapper, DruxtRouterView: ModelWrapper } }) as Component
    const label = (value: unknown) => (value as { label?: string } | undefined)?.label
    const fake = () => {
      useDruxtRouterStore().flushRoutes()
      const { fetch, calls } = drupal({
        'GET /jsonapi': index(),
        'GET /router/translate-path?path=/': translatePath(homeRoute),
        'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
      })
      vi.stubGlobal('fetch', fetch)
      return calls
    }
    const cached = (path: string, routeLabel: string) => ({
      is: 'DruxtRouterEntity', options: ['DruxtRouterEntity'], settings: {}, wrapperProps: ['route', 'modelValue'], listens: true,
      state: { route: { type: 'entity', component: 'druxt-entity', isHomePath: false, label: routeLabel, resolvedPath: path, props: {} } },
    })

    it('still fetches an uncached path after rendering a route another entry already held', async () => {
      const calls = fake()
      const value = ref<unknown>()
      const path = ref('/node/1')
      const nuxtApp = useNuxtApp()
      // As a generated site's client navigation finds it: prerendered data, copied in before the module asks.
      nuxtApp.static.data['druxt:DruxtRouter:/cached:wrapper'] = cached('/cached', 'Cached')
      try {
        await mountSuspended(defineComponent({
          setup: () => () => h(Router, { 'path': path.value, 'modelValue': value.value, 'onUpdate:modelValue': (next: unknown) => { value.value = next } }),
        }))
        await settle(() => expect(label(value.value)).toBe('Borscht'))
        path.value = '/cached'
        await settle(() => expect(label(value.value)).toBe('Cached'))
        expect(requested(calls)).not.toContain('GET /router/translate-path?path=/cached')
        path.value = '/'
        await settle(() => expect(requested(calls)).toContain('GET /router/translate-path?path=/'))
        await settle(() => expect(label(value.value)).toBe('Home'))
      } finally {
        delete nuxtApp.static.data['druxt:DruxtRouter:/cached:wrapper']
      }
    })

    it('hands the wrapper the route on its first render when the parent never re-renders, as on the server', async () => {
      fake()
      firsts.length = 0
      let held: unknown
      // Bound, but the listener changes nothing reactive: a server render never re-renders the parent.
      await mountSuspended(defineComponent({
        setup: () => () => h(Router, { 'path': '/node/1', 'modelValue': undefined, 'onUpdate:modelValue': (next: unknown) => { held = next } }),
      }))
      await settle(() => expect(firsts.length).toBeGreaterThan(0))
      expect(label(firsts[0])).toBe('Borscht')
      expect(label(held)).toBe('Borscht')
    })

    it('hands the wrapper the restored route on its first render after hydration, as the server rendered it', async () => {
      const calls = fake()
      firsts.length = 0
      const nuxtApp = useNuxtApp()
      nuxtApp.payload.data['druxt:DruxtRouter:/node/1:wrapper'] = cached('/node/1', 'Borscht')
      nuxtApp.isHydrating = true
      try {
        await mountSuspended(defineComponent({
          setup: () => () => h(Router, { 'path': '/node/1', 'modelValue': undefined, 'onUpdate:modelValue': () => {} }),
        }))
        await settle()
      } finally {
        nuxtApp.isHydrating = false
      }
      expect(label(firsts[0])).toBe('Borscht')
      expect(calls).toHaveLength(0)
    })
  })
})

describe('useDruxtRouter()', () => {
  it('reads the wrapper\'s props when given, and the module\'s route otherwise', async () => {
    site()
    const Wrapper = defineComponent({
      name: 'DruxtRouterViewFront',
      setup() {
        const { route } = useDruxtRouter()
        return () => h('h1', route.value?.label || 'none')
      },
    })
    await useRouter().push('/')
    const wrapper = await mountSuspended(DruxtRouter, { global: { components: { DruxtRouterViewFront: Wrapper } } })
    await settle(() => expect(wrapper.find('h1').text()).toBe('Home'))

    const alone = await mountSuspended(defineComponent({
      setup() {
        const { route, path } = useDruxtRouter({ route: { label: 'Given' }, path: '/x' })
        return () => h('p', `${route.value?.label} ${path.value}`)
      },
    }))
    expect(alone.text()).toBe('Given /x')
  })

  it('is empty with no props and no module', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup() { const { route, model } = useDruxtRouter(); return () => h('p', `${route.value} ${model.value}`) } }))
    expect(wrapper.text()).toBe('undefined undefined')
  })
})

describe('useDruxtRouterEntity()', () => {
  it('loads the entity through the Druxt store', async () => {
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      [`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht' } } },
    }).fetch)
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { entity } = useDruxtRouterEntity({ type: 'node--recipe', uuid: recipeRoute.entity.uuid })
        return () => h('h1', entity.value ? (entity.value.attributes as { title: string }).title : 'loading')
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('Borscht'))
  })

  // A collection or a view can have put the entity in the Druxt store already. 1.x's mixin then read it from there.
  it('gives an entity the Druxt store already holds, with no request', async () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--recipe']) })
    vi.stubGlobal('fetch', fetch)
    const uuid = '4eb8bcc1-3b2e-4663-89cd-b8ca6d4d0cc9'
    useDruxtStore().addResource({ resource: { data: { type: 'node--recipe', id: uuid, attributes: { title: 'Held' } } } })
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { entity } = useDruxtRouterEntity({ type: 'node--recipe', uuid })
        return () => h('h1', entity.value ? (entity.value.attributes as { title: string }).title : 'loading')
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('Held'))
    expect(requested(calls)).toEqual([])
  })

  it('gives undefined until the entity loads, so a v-if renders nothing', async () => {
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      [`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht' } } },
    }).fetch)
    const seen: unknown[] = []
    const rendered: string[] = []
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { entity } = useDruxtRouterEntity({ type: 'node--recipe', uuid: recipeRoute.entity.uuid })
        seen.push(entity.value)
        return () => {
          const title = entity.value ? (entity.value.attributes as { title: string }).title : ''
          rendered.push(title)
          return title ? h('h1', title) : null
        }
      },
    }))
    expect(seen[0]).toBeUndefined()
    await settle(() => expect(wrapper.text()).toBe('Borscht'))
    // The first render came before the load, and rendered nothing.
    expect(rendered[0]).toBe('')
    const none = await mountSuspended(defineComponent({
      setup() {
        const { entity } = useDruxtRouterEntity({ type: '', uuid: '' })
        return () => h('div', [entity.value === undefined ? 'none' : 'some'])
      },
    }))
    await settle(() => expect(none.text()).toBe('none'))
  })

  // Nuxt fetches again at hydration when the payload holds undefined, so the payload holds null for none.
  it('puts null in the payload for an entity that failed to load or an empty input, and gives undefined', async () => {
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      'GET /jsonapi/node/recipe/gone': { errors: [{ status: '404', title: 'Not Found' }] },
      'GET /jsonapi/node/recipe/broken': () => new Response(JSON.stringify({ errors: [{ status: '500', title: 'Error' }] }), { status: 500, headers: { 'content-type': 'application/vnd.api+json' } }),
    }).fetch)
    const seen: Record<string, unknown> = {}
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const gone = useDruxtRouterEntity({ type: 'node--recipe', uuid: 'gone' })
        const broken = useDruxtRouterEntity({ type: 'node--recipe', uuid: 'broken' })
        const empty = useDruxtRouterEntity({ type: '', uuid: '' })
        return () => {
          Object.assign(seen, { gone: gone.entity.value, broken: broken.entity.value, empty: empty.entity.value })
          return h('p', [gone.pending.value, broken.pending.value, empty.pending.value].join(' '))
        }
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('false false false'))
    const { data } = useNuxtApp().payload
    expect(data['druxt:router-entity::node--recipe:gone']).toBeNull()
    expect(data['druxt:router-entity::node--recipe:broken']).toBeNull()
    expect(data['druxt:router-entity:::']).toBeNull()
    expect(seen).toStrictEqual({ gone: undefined, broken: undefined, empty: undefined })
  })

  it('makes no request at hydration for an entity the server could not load', async () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--recipe']) })
    vi.stubGlobal('fetch', fetch)
    const nuxtApp = useNuxtApp()
    // As the server left it: the handler's null for an entity it could not load.
    nuxtApp.payload.data['druxt:router-entity::node--recipe:hydrated'] = null
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(defineComponent({
        setup() {
          const { entity, pending } = useDruxtRouterEntity({ type: 'node--recipe', uuid: 'hydrated' })
          return () => h('p', `${entity.value === undefined ? 'none' : 'some'} ${pending.value}`)
        },
      }))
      await settle()
      expect(wrapper.text()).toBe('none false')
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(calls).toHaveLength(0)
  })

  it('loads a translated route\'s entity under its langcode', async () => {
    const entity = (id: string, title: string) => ({ data: { type: 'node--recipe', id, attributes: { title } } })
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      'GET /es/jsonapi': index('/es', ['node--recipe']),
      [`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: entity(recipeRoute.entity.uuid, 'Recipe'),
      [`GET /es/jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: entity(recipeRoute.entity.uuid, 'Receta'),
    })
    vi.stubGlobal('fetch', fetch)
    const wrapper = await mountSuspended(defineComponent({
      props: druxtRouterEntityProps,
      setup(props) {
        const { entity: loaded } = useDruxtRouterEntity(props)
        return () => h('p', loaded.value ? (loaded.value.attributes as { title: string }).title : '')
      },
    }), { props: { type: 'node--recipe', uuid: recipeRoute.entity.uuid, langcode: 'es' } })
    await settle(() => expect(wrapper.text()).toBe('Receta'))
    expect(calls.map((c) => c.url)).toContainEqual(expect.stringContaining('/es/jsonapi/node/recipe/'))
  })

  it('reloads when its reactive input changes', async () => {
    const entity = (id: string) => ({ data: { type: 'node--recipe', id, attributes: { title: id } } })
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      [`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: entity(recipeRoute.entity.uuid),
      [`GET /jsonapi/node/recipe/${SECOND_RECIPE}`]: entity(SECOND_RECIPE),
    }).fetch)
    const uuid = ref(recipeRoute.entity.uuid)
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { entity: loaded } = useDruxtRouterEntity(() => ({ type: 'node--recipe', uuid: uuid.value }))
        return () => h('p', loaded.value ? loaded.value.id : '')
      },
    }))
    await settle(() => expect(wrapper.text()).toBe(recipeRoute.entity.uuid))
    uuid.value = SECOND_RECIPE
    await settle(() => expect(wrapper.text()).toBe(SECOND_RECIPE))
  })
})
