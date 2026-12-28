import 'regenerator-runtime/runtime'
import { createLocalVue } from '@vue/test-utils'
import mockAxios from 'jest-mock-axios'
import Vuex from 'vuex'

import { DruxtClient } from '../../../druxt/src'
import { DruxtViewsStore } from '../../src'

const { baseUrl } = require('../../../../test/drupal')

createLocalVue().use(Vuex)

test("getResults goes through the site's proxy", async () => {
  mockAxios.create.mockClear()
  const store = new Vuex.Store()
  store.$druxt = new DruxtClient(baseUrl, { proxy: { api: true } })
  DruxtViewsStore({ store })

  const { data } = await store.dispatch('druxt/views/getResults', {
    displayId: 'page_1',
    prefix: 'en',
    viewId: 'recipes',
  })
  expect(data.length).toBeGreaterThan(0)

  // The browser asks the site itself, with no Drupal address in the request.
  expect(mockAxios.create).toHaveBeenCalledTimes(1)
  expect(mockAxios.create.mock.calls[0][0].baseURL).toBeUndefined()
  const urls = mockAxios.get.mock.calls.map(([url]) => url)
  expect(urls).toContain('/en/jsonapi/views/recipes/page_1')
  expect(urls.filter((url) => url.includes('://'))).toStrictEqual([])
})
