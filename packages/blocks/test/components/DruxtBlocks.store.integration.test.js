import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import mockAxios from 'axios'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtRouterStore } from '../../../router/src'
import DruxtBlock from '../../src/components/DruxtBlock.vue'
import DruxtBlockRegion from '../../src/components/DruxtBlockRegion.vue'
import DruxtBlockBlockContent from '../../src/components/blocks/DruxtBlockBlockContent.vue'

const { baseUrl, drupal } = require('../../../../test/drupal')
const {
  NuxtFetch,
  holdFetchDelay,
  settle,
} = require('../../../../test/nuxt-fetch')

// A mounted DruxtBlockRegion and DruxtBlock follow a flush of what they show
// (#1115), against the mock's Umami theme.

const blockRequests = () =>
  drupal
    .requests()
    .filter(({ path }) => /\/jsonapi\/block\/block(\/|$)/.test(path)).length
// The region's own request, for the collection of its blocks. The blocks it
// renders each fetch their own resource as well.
const regionRequests = () =>
  drupal.requests().filter(({ path }) => /\/jsonapi\/block\/block$/.test(path))
    .length

const mountBlocks = async (template, data = {}, settings = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.mixin(NuxtFetch)
  for (const component of [
    DruxtBlock,
    DruxtBlockBlockContent,
    DruxtBlockRegion,
    DruxtWrapper,
  ]) {
    localVue.component(component.name, component)
  }

  const store = new Vuex.Store()
  DruxtStore({ store })
  store.$druxt = new DruxtClient(baseUrl)
  DruxtRouterStore({ store })
  store.state.druxtRouter.route = { isHomePath: true, resolvedPath: '/en/node' }
  store.app = { context: { error: () => {}, isStatic: false }, store }

  const root = mount(
    { data: () => data, template: `<div>${template}</div>` },
    {
      localVue,
      mocks: {
        $druxt: { settings },
        $nuxt: { context: { isDev: false } },
        $route: { meta: {}, path: '/' },
      },
      store,
      stubs: ['DruxtDebug', 'DruxtEntity'],
    },
  )
  await settle(localVue)

  return { localVue, store, root }
}

const ids = (blocks) => (blocks || []).map(({ id }) => id)

// The query a region fetches its blocks with.
const regionQuery = (name) =>
  new DrupalJsonApiParams()
    .addFilter('region', name)
    .addFilter('status', '1')
    .addFilter('theme', 'umami')
    .addSort('weight')
    .addFields('block--block', ['drupal_internal__id', 'visibility', 'weight'])

describe('DruxtBlockRegion follows the store', () => {
  test('clearCache fetches the region again', async () => {
    const { localVue, store, root } = await mountBlocks(
      '<DruxtBlockRegion ref="region" name="header" theme="umami" />',
    )
    const region = root.vm.$refs.region
    const blocks = ids(region.blocks)
    expect(blocks.length).toBeGreaterThan(0)
    const before = regionRequests()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(regionRequests()).toBe(before + 1)
    expect(ids(region.blocks)).toStrictEqual(blocks)
  })

  test('the region keeps its blocks while it fetches again', async () => {
    const { localVue, store, root } = await mountBlocks(
      '<DruxtBlockRegion ref="region" name="header" theme="umami" />',
    )
    const region = root.vm.$refs.region
    const blocks = ids(region.blocks)
    const before = regionRequests()
    // Held before the mock answers, so the region has nothing new to show yet.
    const { entered, release } = mockAxios.__hold(/\/jsonapi\/block\/block\?/)
    try {
      store.dispatch('druxt/clearCache')
      await entered
      expect(ids(region.blocks)).toStrictEqual(blocks)
    } finally {
      release()
    }
    await settle(localVue)
    expect(regionRequests()).toBe(before + 1)
    expect(ids(region.blocks)).toStrictEqual(blocks)
  })

  test('a clearCache while a new region name loads fetches it again', async () => {
    const { localVue, store, root } = await mountBlocks(
      '<DruxtBlockRegion ref="region" :name="name" theme="umami" />',
      { name: 'header' },
    )
    const region = root.vm.$refs.region
    const before = regionRequests()
    const { entered, release } = mockAxios.__hold(/\/jsonapi\/block\/block\?/)
    try {
      root.vm.name = 'footer'
      await entered
      // The held request started before this flush, so the store won't keep its answer.
      store.dispatch('druxt/clearCache')
    } finally {
      release()
    }
    await settle(localVue)

    expect(regionRequests()).toBe(before + 2)
    expect(
      store.getters['druxt/hasCollection']({
        type: 'block--block',
        query: regionQuery('footer'),
        prefix: region.lang,
      }),
    ).toBe(true)
  })

  test('a new region name fetches once', async () => {
    const { localVue, root } = await mountBlocks(
      '<DruxtBlockRegion ref="region" :name="name" theme="umami" />',
      { name: 'header' },
    )
    const before = regionRequests()

    root.vm.name = 'footer'
    await settle(localVue)

    expect(regionRequests()).toBe(before + 1)
  })
})

describe('DruxtBlock follows the store', () => {
  test('clearCache fetches a block by UUID again', async () => {
    const region = await mountBlocks(
      '<DruxtBlockRegion ref="region" name="header" theme="umami" />',
    )
    const uuid = region.root.vm.$refs.region.blocks[0].id

    const { localVue, store, root } = await mountBlocks(
      `<DruxtBlock ref="block" uuid="${uuid}" />`,
    )
    const block = root.vm.$refs.block
    expect(block.block.id).toBe(uuid)
    const before = blockRequests()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(blockRequests()).toBe(before + 1)
    expect(block.block.id).toBe(uuid)
  })

  test('a block the region stores again in part during a running fetch fetches in full', async () => {
    const region = await mountBlocks(
      '<DruxtBlockRegion ref="region" name="header" theme="umami" />',
    )
    const uuid = region.root.vm.$refs.region.blocks[0].id

    const { localVue, store, root } = await mountBlocks(
      `<DruxtBlock ref="block" uuid="${uuid}" />`,
    )
    const block = root.vm.$refs.block
    const { entered, release } = holdFetchDelay()
    try {
      block.$fetch()
      await entered
      store.dispatch('druxt/clearCache')
      await localVue.nextTick()
      // A region's collection stores each of its blocks with three fields.
      await store.dispatch('druxt/getCollection', {
        type: 'block--block',
        query: regionQuery('header'),
        prefix: block.lang,
      })
      expect(
        store.state.druxt.resources['block--block'][uuid][block.lang]
          ._druxt_full,
      ).toBeFalsy()
    } finally {
      release()
    }
    await settle(localVue)

    expect(
      store.state.druxt.resources['block--block'][uuid][block.lang]._druxt_full,
    ).toBeTruthy()
    expect(block.block.attributes.plugin).toBeTruthy()
  })

  test('a block the region stores again in part after a second clearCache fetches in full', async () => {
    const region = await mountBlocks(
      '<DruxtBlockRegion ref="region" name="header" theme="umami" />',
    )
    const uuid = region.root.vm.$refs.region.blocks[0].id

    const { localVue, store, root } = await mountBlocks(
      `<DruxtBlock ref="block" uuid="${uuid}" />`,
    )
    const block = root.vm.$refs.block
    const { entered, release } = mockAxios.__hold(
      new RegExp(`/jsonapi/block/block/${uuid}`),
    )
    try {
      store.dispatch('druxt/clearCache')
      await entered
      // The held request started before this flush, so the store won't keep its answer.
      store.dispatch('druxt/clearCache')
      // A region's collection stores each of its blocks with three fields.
      await store.dispatch('druxt/getCollection', {
        type: 'block--block',
        query: regionQuery('header'),
        prefix: block.lang,
      })
      expect(
        store.state.druxt.resources['block--block'][uuid][block.lang]
          ._druxt_full,
      ).toBeFalsy()
    } finally {
      release()
    }
    await settle(localVue)

    expect(
      store.state.druxt.resources['block--block'][uuid][block.lang]._druxt_full,
    ).toBeTruthy()
  })

  test('clearCache fetches a block by ID again', async () => {
    const region = await mountBlocks(
      '<DruxtBlockRegion ref="region" name="header" theme="umami" />',
    )
    const id =
      region.root.vm.$refs.region.blocks[0].attributes.drupal_internal__id

    const { localVue, store, root } = await mountBlocks(
      `<DruxtBlock ref="block" id="${id}" />`,
    )
    const block = root.vm.$refs.block
    expect(block.block.attributes.drupal_internal__id).toBe(id)
    const before = blockRequests()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(blockRequests()).toBe(before + 1)
    expect(block.block.attributes.drupal_internal__id).toBe(id)
  })

  test('clearCache brings back a content block when the site limits the block fields', async () => {
    const settings = { blocks: { query: { fields: [] } } }
    const { localVue, store, root } = await mountBlocks(
      '<DruxtBlock ref="block" id="umami_banner_home" />',
      {},
      settings,
    )
    const content = () => root.findComponent(DruxtBlockBlockContent).vm
    expect(content().propsData.uuid).toBeTruthy()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(content().propsData.uuid).toBeTruthy()
  })
})
