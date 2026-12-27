import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, useModel } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, createError, useNuxtApp, useRouter, useState } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import DruxtBlockComponent from '../../packages/blocks/src/runtime/components/DruxtBlock'
import DruxtBlockRegionComponent from '../../packages/blocks/src/runtime/components/DruxtBlockRegion'
import DruxtBlockBlockContent from '../../packages/blocks/src/runtime/components/blocks/DruxtBlockBlockContent'
import { DRUXT_BLOCKS_STATE } from '../../packages/blocks/src/runtime/placements'
import { trimPlacement } from '../../packages/blocks/src/runtime/server/placements'
import type { DruxtBlockPlacement } from '../../packages/blocks/src/runtime/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import { drupal, homeRoute, index, individual, requested } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import umamiEn from '../unit/fixtures/blocks/placements.umami.en.json'
import umamiEs from '../unit/fixtures/blocks/placements.umami.es.json'
import { matchAnyPath, nest, settle } from './helpers'

// The block content rule 1.x fixed in 0.26.0 (#1152): after the page changes language in the browser, a content
// block renders in the new language without a reload.

enableAutoUnmount(afterEach)

const EN = (umamiEn.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))
const ES = (umamiEs.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))
const BANNER = EN.find((p) => p.attributes.drupal_internal__id === 'umami_banner_home')!

// The banner's block content entity, as Drupal answers under each language's prefix.
const BANNER_UUID = '9aadf4a1-ded6-4017-a10d-a5e043396edf'
const banner = (langcode: string, title: string): FakeResource => ({
  type: 'block_content--banner_block',
  id: BANNER_UUID,
  attributes: { langcode, info: 'Umami Home Banner', field_title: title },
  relationships: {},
} as FakeResource)
const TITLES = { en: 'Super easy vegetarian pasta bake', es: 'Pasta vegetariana al horno súper fácil' }

// The site's wrapper for the banner's entity. It shows the language and the title of the entity it is handed.
const Banner = defineComponent({
  props: { modelValue: { type: Object, default: undefined } },
  emits: ['update:modelValue'],
  setup(props) {
    const model = useModel(props, 'modelValue')
    return () => {
      const attributes = (model.value as { attributes?: Record<string, string> } | undefined)?.attributes
      return h('p', { 'class': 'banner', 'data-langcode': attributes?.langcode }, attributes?.field_title)
    }
  },
})

const block = () => nest(defineComponent({ ...DruxtBlockComponent, components: { DruxtBlockBlockContent } }) as Component)
const region = () => nest(defineComponent({ ...DruxtBlockRegionComponent }) as Component)

let calls: Call[]
let requests: string[] = []
/** The requests for the banner's entity, by path. */
const entityCalls = () => requested(calls).filter((r) => r.includes(BANNER_UUID)).map((r) => r.split('?')[0]!)

beforeAll(() => {
  const served: Record<string, DruxtBlockPlacement[]> = { en: EN, es: ES }
  for (const name of ['en', 'es', '-']) {
    registerEndpoint(`/api/_druxt/blocks/umami/${name}`, () => {
      requests.push(name)
      if (!served[name]) throw createError({ statusCode: 404 })
      return served[name]
    })
  }
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtEntityBlockContentBannerBlock', Banner)
  app.component('DruxtBlockBlockContent', DruxtBlockBlockContent)
})

beforeEach(() => {
  const router = useRouter()
  matchAnyPath()
  // A route under each language's prefix, with the language as its meta, as druxt-router's module adds them.
  for (const langcode of ['en', 'es']) {
    if (!router.hasRoute(`druxt-carry-test__${langcode}`)) {
      router.addRoute({ name: `druxt-carry-test__${langcode}`, path: `/${langcode}/:slug(.*)*`, component: { render: () => null }, meta: { langcode } })
    }
  }
  requests = []
  clearNuxtData()
  useDruxtStore().clearCache()
  useState(DRUXT_BLOCKS_STATE).value = {}
  useDruxtRouterStore().route = homeRoute as never
  // No display schema: the site's wrapper renders the entity itself.
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  const fake = drupal({
    'GET /en/jsonapi': index('/en', ['block_content--banner_block']),
    'GET /es/jsonapi': index('/es', ['block_content--banner_block']),
    [`GET /en/jsonapi/block_content/banner_block/${BANNER_UUID}`]: individual(banner('en', TITLES.en)),
    [`GET /es/jsonapi/block_content/banner_block/${BANNER_UUID}`]: individual(banner('es', TITLES.es)),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})

afterEach(() => vi.restoreAllMocks())

// A block given a language reads its placement in it, and its content with it, whatever the page's language is.
describe('a content block given a language of its own', () => {
  it('DruxtBlock: reads the block content under the block\'s prefix, and renders it in that language', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: BANNER, langcode: 'es' }, route: '/en/recipes' })
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.es))
    expect(wrapper.find('.banner').attributes('data-langcode')).toBe('es')
    expect(entityCalls()).toEqual([`GET /es/jsonapi/block_content/banner_block/${BANNER_UUID}`])
  })
})

describe('a content block after a client language switch (#1152)', () => {
  it('DruxtBlock: reads the block content under the new prefix, and renders it in the new language', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: BANNER }, route: '/en/recipes' })
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.en))
    expect(wrapper.find('.banner').attributes('data-langcode')).toBe('en')
    expect(entityCalls()).toEqual([`GET /en/jsonapi/block_content/banner_block/${BANNER_UUID}`])

    await useRouter().push('/es/recipes')
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.es))
    expect(wrapper.find('.banner').attributes('data-langcode')).toBe('es')
    expect(wrapper.text()).not.toContain(TITLES.en)
    expect(entityCalls()).toEqual([
      `GET /en/jsonapi/block_content/banner_block/${BANNER_UUID}`,
      `GET /es/jsonapi/block_content/banner_block/${BANNER_UUID}`,
    ])
  })

  it('DruxtBlock: renders each language\'s copy from the store when the page switches back', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: BANNER }, route: '/en/recipes' })
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.en))
    await useRouter().push('/es/recipes')
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.es))
    await useRouter().push('/en/recipes')
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.en))
    expect(wrapper.find('.banner').attributes('data-langcode')).toBe('en')
  })

  // 0.25.0: a content block renders with no stored resource of its own. After a cache clear, as a sign-out makes,
  // it reads its content again, and keeps what it shows until the answer arrives.
  it('DruxtBlock: reads the block content again after a cache clear, and keeps it on the page meanwhile', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: BANNER }, route: '/en/recipes' })
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.en))
    expect(entityCalls()).toHaveLength(1)

    useDruxtStore().clearCache()
    await settle(() => expect(entityCalls()).toHaveLength(2))
    expect(wrapper.find('.banner').text()).toBe(TITLES.en)
    expect(entityCalls()[1]).toBe(`GET /en/jsonapi/block_content/banner_block/${BANNER_UUID}`)
  })

  it('DruxtBlockRegion: a content block it placed renders in the new language', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'banner_top' }, route: '/en' })
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.en))

    await useRouter().push('/es')
    await settle(() => expect(wrapper.find('.banner').text()).toBe(TITLES.es))
    expect(wrapper.find('.banner').attributes('data-langcode')).toBe('es')
    expect(wrapper.text()).not.toContain(TITLES.en)
    expect(requests).toEqual(['en', 'es'])
    expect(entityCalls()).toEqual([
      `GET /en/jsonapi/block_content/banner_block/${BANNER_UUID}`,
      `GET /es/jsonapi/block_content/banner_block/${BANNER_UUID}`,
    ])
  })
})
