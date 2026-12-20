import { createLocalVue } from '@vue/test-utils'
import axios from 'axios'
import { DruxtClient, DruxtStore } from 'druxt'
import mockAxios from 'jest-mock-axios'
import Vuex from 'vuex'

import { DruxtViewsStore } from '../../src'

jest.mock('axios')

// Setup mock data.
const viewId = 'featured_articles'
const displayId = 'page_1'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

let store

describe('DruxtViewsStore', () => {
  beforeEach(() => {
    mockAxios.reset()

    // Setup vuex store.
    store = new Vuex.Store()
    DruxtStore({ store })
    DruxtViewsStore({ store })

    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org', {
      axios,
    })
    // Reset the shared JSON:API index cache.
    Object.keys(store.$druxt.index).forEach(
      (key) => delete store.$druxt.index[key],
    )

    store.app = { context: { error: jest.fn() }, store }
  })

  test('init', () => {
    expect(() => {
      DruxtViewsStore({})
    }).toThrow('Vuex store not found.')
  })

  test('addResults', async () => {
    // Ensure that the results state is empty.
    expect(store.state['druxt/views'].results).toStrictEqual({})

    // Ensure that bad data does not get committed to state.
    store.commit('druxt/views/addResults', {})
    expect(store.state['druxt/views'].results).toStrictEqual({})

    // Ensure that good data is committed to state.
    const results = await store.$druxt.getResource(
      `views--${viewId}`,
      displayId,
    )

    store.commit('druxt/views/addResults', {
      results,
      viewId,
      displayId,
      hash: '_default',
    })
    expect(
      store.state['druxt/views'].results[viewId][displayId][undefined]._default,
    ).toBe(results)
    expect(Object.keys(store.state['druxt/views'].results)).toHaveLength(1)
  })

  test('flushResults', async () => {
    // Ensure that the results state is populated.
    const results = await store.$druxt.getResource(
      `views--${viewId}`,
      displayId,
    )
    const prefix = 'en'
    store.commit('druxt/views/addResults', {
      results,
      viewId,
      displayId,
      prefix,
      hash: '_default',
    })
    expect(
      store.state['druxt/views'].results[viewId][displayId][prefix]._default,
    ).toBe(results)

    store.commit('druxt/views/flushResults', {
      viewId,
      displayId,
      prefix,
      hash: '_default',
    })
    expect(
      store.state['druxt/views'].results[viewId][displayId][prefix],
    ).toStrictEqual({})

    store.commit('druxt/views/addResults', {
      results,
      viewId,
      displayId,
      prefix,
      hash: '_default',
    })
    store.commit('druxt/views/flushResults', { viewId, displayId, prefix })
    expect(store.state['druxt/views'].results[viewId][displayId]).toStrictEqual(
      {},
    )

    // A flush of results that aren't stored doesn't change the store.
    store.commit('druxt/views/flushResults', {
      viewId,
      displayId,
      prefix,
      hash: '_default',
    })
    store.commit('druxt/views/flushResults', {
      viewId: 'missing',
      displayId,
      prefix,
    })
    expect(store.state['druxt/views'].results[viewId][displayId]).toStrictEqual(
      {},
    )

    store.commit('druxt/views/flushResults', { viewId, displayId })
    expect(store.state['druxt/views'].results[viewId][displayId]).toStrictEqual(
      {},
    )

    store.commit('druxt/views/flushResults', { viewId })
    expect(store.state['druxt/views'].results[viewId]).toStrictEqual({})

    store.commit('druxt/views/flushResults', {})
    expect(store.state['druxt/views'].results).toStrictEqual({})
  })

  test('getResults - a flushed query is fetched again', async () => {
    store.$druxt.getResource = jest.fn(async () => ({ data: [] }))
    await store.dispatch('druxt/views/getResults', {
      viewId,
      displayId,
      prefix: 'en',
    })
    store.commit('druxt/views/flushResults', {
      viewId,
      displayId,
      prefix: 'en',
      hash: '_default',
    })

    expect(
      await store.dispatch('druxt/views/getResults', {
        viewId,
        displayId,
        prefix: 'en',
      }),
    ).toStrictEqual({ data: [] })
    expect(store.$druxt.getResource).toHaveBeenCalledTimes(2)
  })

  test('getResults - a flush during the request drops the results', async () => {
    const pending = []
    store.$druxt.getResource = jest.fn(
      () => new Promise((resolve) => pending.push(resolve)),
    )

    const before = store.dispatch('druxt/views/getResults', {
      viewId,
      displayId,
    })
    await Promise.resolve()
    store.commit('druxt/views/flushResults', {})

    // The caller gets its results, and nothing is stored.
    pending[0]({ data: [] })
    expect(await before).toStrictEqual({ data: [] })
    expect(store.state['druxt/views'].results).toStrictEqual({})

    // A call after the flush fetches and stores.
    const after = store.dispatch('druxt/views/getResults', {
      viewId,
      displayId,
    })
    await Promise.resolve()
    pending[1]({ data: [{ id: 'fresh' }] })
    await after
    expect(
      store.state['druxt/views'].results[viewId][displayId][undefined]._default
        .data[0].id,
    ).toBe('fresh')
    expect(store.$druxt.getResource).toHaveBeenCalledTimes(2)
  })

  test('getResults', async () => {
    const query = { viewId, displayId, query: {} }
    const results = await store.dispatch('druxt/views/getResults', query)

    expect(results).toHaveProperty('jsonapi')
    expect(results).toHaveProperty('data')
    expect(results).toHaveProperty('meta')
    expect(results).toHaveProperty('links')

    // Ensure additional requests to the same route don't trigger an additional request.
    expect(mockAxios.get).toHaveBeenCalledTimes(2)
    await store.dispatch('druxt/views/getResults', query)
    expect(mockAxios.get).toHaveBeenCalledTimes(2)

    // Bypass cache
    const getResource = jest.spyOn(store.$druxt, 'getResource')
    const cache = await store.dispatch('druxt/views/getResults', {
      ...query,
      bypassCache: true,
    })
    expect(mockAxios.get).toHaveBeenCalledTimes(3)
    // The bypass reaches the client, so the server's process cache is skipped too.
    expect(getResource.mock.calls[0][4]).toStrictEqual({ bypassCache: true })
    getResource.mockRestore()

    // Fallback to cache
    store.$druxt.getResource = jest.fn(() => {
      throw new Error()
    })
    const fallback = await store.dispatch('druxt/views/getResults', {
      ...query,
      bypassCache: true,
    })
    expect(mockAxios.get).toHaveBeenCalledTimes(3)
    expect(fallback).toBe(cache)
  })
})
