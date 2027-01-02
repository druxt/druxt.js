import { createLocalVue } from '@vue/test-utils'
import Vuex from 'vuex'

import { DruxtMenuStore } from '../../src'

const localVue = createLocalVue()
localVue.use(Vuex)

test("a store with the server's state answers from it", async () => {
  const home = { id: 'home', attributes: { title: 'Home' } }
  const server = new Vuex.Store()
  DruxtMenuStore({ store: server })
  server.$druxtMenu = { get: jest.fn(async () => ({ entities: [home] })) }
  await server.dispatch('druxtMenu/get', { name: 'main', prefix: 'en' })

  // As Nuxt puts the state in the page, and back in the browser's store.
  const store = new Vuex.Store()
  store.replaceState(JSON.parse(JSON.stringify(server.state)))
  DruxtMenuStore({ store })
  store.$druxtMenu = { get: jest.fn() }

  expect(
    await store.dispatch('druxtMenu/get', { name: 'main', prefix: 'en' }),
  ).toStrictEqual([home])
  expect(store.$druxtMenu.get).not.toHaveBeenCalled()
})
