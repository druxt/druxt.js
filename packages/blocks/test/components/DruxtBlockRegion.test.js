import 'regenerator-runtime/runtime'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import Vuex from 'vuex'
import mockAxios from 'jest-mock-axios'

import { DruxtRouterStore } from '../../../router/src'
import DruxtRouter from '../../../router/src/components/DruxtRouter.vue'
import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtBlockRegion from '../../src/components/DruxtBlockRegion.vue'

jest.mock('axios')

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

let store

const mountComponent = (name = null, options = {}) => {
  const propsData = { theme: 'umami' }
  if (name) {
    propsData.name = name
  }

  const mocks = {
    $fetchState: { pending: true },
    $route: { meta: {} },
  }

  return shallowMount(DruxtBlockRegion, {
    localVue,
    mocks,
    propsData,
    store,
    ...options,
  })
}

describe('Component - DruxtBlockRegion', () => {
  beforeEach(() => {
    mockAxios.reset()

    // Setup vuex store.
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')

    DruxtRouterStore({ store })
    store.$druxtRouter = () =>
      new DruxtRouter('https://api.umami.demo.druxtjs.org')
    store.state.druxtRouter.route = {
      isHomePath: true,
      resolvedPath: '/en/node',
    }

    store.app = { context: { error: jest.fn() }, store }
  })

  test('default', async () => {
    const wrapper = mountComponent()
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtBlockRegion.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtBlockRegion:content:0')

    // Props.
    expect(wrapper.vm.name).toBe('content')
    expect(wrapper.vm.theme).toBe('umami')

    // Data
    expect(wrapper.vm.blocks.length).toBe(1)

    // Vuex
    expect(wrapper.vm.route).toStrictEqual({
      isHomePath: true,
      resolvedPath: '/en/node',
    })

    // Methods.
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[0])).toBe(true)

    // DruxtModule.
    expect(wrapper.vm.component.options.length).toBe(3)
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtBlockRegionContentUmami',
      'DruxtBlockRegionContent',
      'DruxtBlockRegionDefault',
    ])
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')

    // Default slot.
    const slot = wrapper.vm.getScopedSlots().default()
    expect(slot.tag).toBe('div')
  })

  test('sort', async () => {
    const wrapper = mountComponent('banner_top')
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtBlockRegion.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtBlockRegion:banner_top:0')

    // Props.
    expect(wrapper.vm.name).toBe('banner_top')
    expect(wrapper.vm.theme).toBe('umami')

    // Data
    expect(wrapper.vm.blocks.length).toBe(3)

    // Vuex
    expect(wrapper.vm.route).toStrictEqual({
      isHomePath: true,
      resolvedPath: '/en/node',
    })

    // Methods.
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[0])).toBe(false)
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[1])).toBe(true)
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[2])).toBe(true)

    store.state.druxtRouter.route = {
      isHomePath: false,
      resolvedPath: '/recipes',
    }
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[0])).toBe(true)
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[1])).toBe(false)
    expect(wrapper.vm.isVisible(wrapper.vm.blocks[2])).toBe(false)

    // DruxtModule.
    expect(wrapper.vm.component.options.length).toBe(3)
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtBlockRegionBannerTopUmami',
      'DruxtBlockRegionBannerTop',
      'DruxtBlockRegionDefault',
    ])

    // Assert that the results are correctly sorted.
    expect(
      wrapper.vm.blocks[0].attributes.weight <
        wrapper.vm.blocks[1].attributes.weight,
    ).toBeTruthy()
  })

  // Each case runs with negate off and on: hiding a block on the listed
  // pages is showing it everywhere else.
  test.each([
    ['matches a listed path', '/recipes', '/recipes', true],
    ['matches <front> on the home page', '<front>', '/en/node', true],
    [
      'matches one of several pages on Windows line endings',
      '<front>\r\n/recipes',
      '/recipes',
      true,
    ],
    [
      'matches none of several other pages',
      '<front>\n/recipes',
      '/about',
      false,
    ],
    ['matches regardless of case', '/RECIPES', '/recipes', true],
    [
      'matches a percent-encoded alias',
      '/recetas/café',
      '/es/recetas/caf%C3%A9',
      true,
    ],
    [
      'matches a percent-encoded capital regardless of case',
      '/café',
      '/caf%C3%89',
      true,
    ],
    ['keeps a path that is not valid percent-encoding', '/100%', '/100%', true],
    ['decodes the alias once', '/a%20b', '/a%2520b', true],
    [
      'matches anything below a wildcard',
      '/recipes/*',
      '/Recipes/soup/tomato',
      true,
    ],
    [
      'matches a wildcard from the start of the path only',
      '/recipes/*',
      '/other/recipes/soup',
      false,
    ],
    [
      'matches the text after a wildcard at the end of the path only',
      '/recipes/*/edit',
      '/recipes/soup/edit/more',
      false,
    ],
    [
      'matches dots and pluses as themselves',
      '/v1.0/c++/*',
      '/v1.0/c++/guide',
      true,
    ],
    ['does not read a dot as any character', '/v1.0/*', '/v1x0/guide', false],
    [
      'matches two wildcards',
      '/recipes/*/tags/*',
      '/recipes/soup/tags/red',
      true,
    ],
    [
      'matches two wildcards only with the text between them',
      '/recipes/*/tags/*',
      '/recipes/soup',
      false,
    ],
  ])('the Pages setting %s', (_, pages, resolvedPath, matches) => {
    // Only /en/node is the home page here.
    store.state.druxtRouter.route = {
      isHomePath: resolvedPath === '/en/node',
      resolvedPath,
    }
    const { vm } = mountComponent(null, {
      propsData: { theme: 'umami', langcode: 'es' },
    })
    const visible = (negate) =>
      vm.isVisible({
        attributes: { visibility: { request_path: { pages, negate } } },
      })

    expect(visible(false)).toBe(matches)
    expect(visible(true)).toBe(!matches)
  })

  test('a block limited to a path shows under a language prefix that is not the langcode', () => {
    store.$druxt.options.prefixes = { en: '', es: 'spanish' }
    const mocks = {
      $druxt: store.$druxt,
      $fetchState: { pending: true },
      $route: { meta: {} },
    }
    const wrapper = mountComponent('banner_top', {
      mocks,
      propsData: { langcode: 'es', name: 'banner_top', theme: 'umami' },
    })
    const block = {
      attributes: {
        visibility: { request_path: { negate: false, pages: '/recipes' } },
      },
    }

    store.state.druxtRouter.route = {
      isHomePath: false,
      resolvedPath: '/spanish/recipes',
    }
    expect(wrapper.vm.isVisible(block)).toBe(true)

    // The prefix is a whole path segment, percent-encoded or not.
    store.state.druxtRouter.route = {
      isHomePath: false,
      resolvedPath: '/spanish-food/recipes',
    }
    expect(wrapper.vm.isVisible(block)).toBe(false)
    store.$druxt.options.prefixes = { en: '', fr: 'français' }
    const french = mountComponent('banner_top', {
      mocks,
      propsData: { langcode: 'fr', name: 'banner_top', theme: 'umami' },
    })
    store.state.druxtRouter.route = {
      isHomePath: false,
      resolvedPath: '/fran%C3%A7ais/recipes',
    }
    expect(french.vm.isVisible(block)).toBe(true)
  })

  test.each([
    ['a node', 'node', '1', '/node/1', '/node/2'],
    ['a term', 'taxonomy_term', '7', '/taxonomy/term/7', '/taxonomy/term/8'],
    ['a user', 'user', '3', '/user/3', '/user/4'],
  ])(
    'a listed system path matches the aliased page of %s',
    (_, type, id, systemPath, otherPath) => {
      const { vm } = mountComponent(null, {
        propsData: { theme: 'umami', langcode: 'en' },
      })
      const visible = (pages, negate = false) =>
        vm.isVisible({
          attributes: { visibility: { request_path: { pages, negate } } },
        })
      store.state.druxtRouter.route = {
        entity: { type, id },
        isHomePath: false,
        resolvedPath: '/about',
      }

      // Drupal checks the alias and the system path.
      expect(visible(systemPath)).toBe(true)
      expect(visible(systemPath, true)).toBe(false)
      expect(visible('/about')).toBe(true)
      expect(visible(`/about\r\n${systemPath.toUpperCase()}`)).toBe(true)
      expect(visible(otherPath)).toBe(false)
      expect(visible(otherPath, true)).toBe(true)
    },
  )

  test('no system path without a complete entity on an aliased page', () => {
    const { vm } = mountComponent(null, {
      propsData: { theme: 'umami', langcode: 'en' },
    })
    const visible = (pages) =>
      vm.isVisible({
        attributes: { visibility: { request_path: { pages, negate: false } } },
      })
    store.state.druxtRouter.route = {
      isHomePath: false,
      resolvedPath: '/about',
    }
    expect(visible('/node/1')).toBe(false)
    expect(visible('/about')).toBe(true)

    // A type without an id has no system path either.
    store.state.druxtRouter.route = {
      entity: { type: 'node' },
      isHomePath: false,
      resolvedPath: '/about',
    }
    expect(visible('/node/1')).toBe(false)
    expect(visible('/about')).toBe(true)
  })

  test('custom default slot', async () => {
    const scopedSlots = { default: jest.fn() }
    const wrapper = mountComponent(null, { scopedSlots })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtBlockRegion.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtBlockRegion:content:0')

    wrapper.vm.getScopedSlots().default()
    expect(scopedSlots.default).toHaveBeenCalledWith({
      blocks: wrapper.vm.blocks,
      name: 'content',
      theme: 'umami',
    })
  })

  test('watch - props $fetch', async () => {
    const $fetch = jest.fn()
    expect($fetch).toHaveBeenCalledTimes(0)

    DruxtBlockRegion.watch.name.call({ $fetch })
    expect($fetch).toHaveBeenCalledTimes(1)

    DruxtBlockRegion.watch.theme.call({ $fetch })
    expect($fetch).toHaveBeenCalledTimes(2)
  })

  test('a fetch whose language changed while it ran leaves the blocks alone', async () => {
    // Each request waits for the test, so the language can change while it runs.
    const pending = []
    const hold = () => new Promise((resolve) => pending.push(resolve))
    const wrapper = mountComponent('content', {
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $route: { meta: {} },
      },
      propsData: { name: 'content', theme: 'umami', langcode: 'es' },
    })
    wrapper.vm.getCollection = hold
    const before = wrapper.vm.blocks

    const config = wrapper.vm.$options.druxt.fetchConfig.call(wrapper.vm)
    await wrapper.setProps({ langcode: 'en' })
    pending.shift()({ data: [{ id: 'spanish-block' }] })
    await config
    expect(wrapper.vm.blocks).toBe(before)
  })
})
