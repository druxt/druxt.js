// The static mode's acceptance for navigation modules, in the browser's half: on a generated site, a client navigation
// loads only the target page's `payload.data`, never its Pinia state or its `useState` values, so the menu, the
// breadcrumb and a block region render from what their own entries carry, with no backend.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, reactive, ref, resolveComponent, shallowReactive, shallowRef } from 'vue'
import type { Component } from 'vue'
import { parsePayload } from '#app/composables/payload'
import { clearNuxtData, useNuxtApp, useRouter, useState } from '#imports'
import { DRUXT_LANGUAGES_STATE } from '@druxt/core/runtime'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import { DRUXT_BLOCKS_STATE } from '../../packages/blocks/src/runtime/placements'
import { useDruxtMenuStore } from '../../packages/menu/src/runtime/store'
import { DRUXT_MENU_SOURCE_STATE } from '../../packages/menu/src/runtime/plugins/menu'
// The real payloads `nuxt generate` wrote for the generate fixture's two pages, against the example backend. The
// standalone generate test checks they still match what the build writes.
import frontPayload from '../__fixtures__/static-nav/front.payload.json?raw'
import recipePayload from '../__fixtures__/static-nav/recipe.payload.json?raw'
import { matchAnyPath, settle } from './helpers'

enableAutoUnmount(afterEach)

const RECIPE = '/en/recipes/borscht-with-pork-ribs'
const PAYLOADS: Record<string, string> = { '/': frontPayload, [RECIPE]: recipePayload }

const fetch = vi.fn(async () => {
  throw new Error('The backend is gone: this is a static build.')
})
// The site's own server routes, such as the placements route, which a static host does not serve either.
const siteFetch = vi.fn(async () => {
  throw new Error('No server: this is a static build.')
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
  const router = useRouter()
  if (!router.hasRoute('druxt-static-nav__en')) {
    router.addRoute({ name: 'druxt-static-nav__en', path: '/en/:slug(.*)*', component: { render: () => null }, meta: { langcode: 'en' } })
  }
  matchAnyPath()
})

beforeEach(() => {
  // Nothing a page holds: no async data, no store, no state. The site's languages are the app's own, which the first
  // page's hard load gave the browser, as the language switcher reads them.
  useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: 'en', label: 'English' }, { langcode: 'es', prefix: 'es', label: 'Spanish' }]
  clearNuxtData()
  useDruxtStore().clearCache()
  useDruxtMenuStore().links = {}
  useState(DRUXT_MENU_SOURCE_STATE).value = undefined
  useState(DRUXT_BLOCKS_STATE).value = {}
  useDruxtRouterStore().routes = {}
  fetch.mockClear()
  siteFetch.mockClear()
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('$fetch', siteFetch)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useState(DRUXT_LANGUAGES_STATE).value = []
  useDruxtRouterStore().route = {}
})

/**
 * A client navigation on the static build: Nuxt puts the page's loaded payload data where a navigation reads it, the
 * router's store has the page's route, as its own static restore gives it, and the layout renders.
 *
 * @param path - The page's path.
 */
const navigate = async (path: string) => {
  const payload = await parsePayload(PAYLOADS[path]!) as { data: Record<string, unknown> }
  Object.assign(useNuxtApp().static.data, payload.data)
  const page = Object.entries(payload.data).find(([key]) => key.startsWith('druxt:DruxtRouter:'))![1] as { state: { route: never } }
  useDruxtRouterStore().route = page.state.route
  return mountSuspended(defineComponent({
    setup: () => () => h('div', [
      h(resolveComponent('DruxtBlockRegion') as Component, { theme: 'umami', name: 'pre_header' }),
      h(resolveComponent('DruxtMenu') as Component, { name: 'main' }),
      h(resolveComponent('DruxtBreadcrumb') as Component, { menu: 'main' }),
    ]),
  }), { route: path })
}

describe('a static build\'s client navigation, for the navigation modules', () => {
  it('renders the menu, the breadcrumb and a region in full on a prerendered page, and back, with no request', async () => {
    const recipe = await navigate(RECIPE)
    await settle(() => expect(recipe.findAll('nav.druxt-menu--main > ul > li > a').map((a) => a.text())).toEqual(expect.arrayContaining(['Home', 'Recipes'])))
    await settle(() => expect(recipe.findAll('nav.druxt-breadcrumb li').map((li) => li.text())).toEqual(['Home', 'Recipes', 'Borscht with pork ribs']))
    expect(recipe.findAll('.druxt-language-switcher a').map((a) => a.text())).toEqual(['English', 'Spanish'])
    expect(recipe.find('nav.druxt-menu--account').text()).toContain('Log in')
    recipe.unmount()

    const front = await navigate('/')
    await settle(() => expect(front.findAll('nav.druxt-menu--main > ul > li > a').length).toBeGreaterThan(0))
    expect(front.find('.druxt-language-switcher').exists()).toBe(true)
    front.unmount()

    const again = await navigate(RECIPE)
    await settle(() => expect(again.findAll('nav.druxt-breadcrumb li')).toHaveLength(3))
    await settle()
    expect(fetch).not.toHaveBeenCalled()
    expect(siteFetch).not.toHaveBeenCalled()
  })
})
