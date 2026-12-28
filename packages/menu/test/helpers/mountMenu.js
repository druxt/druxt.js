import { createLocalVue, mount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import { compileToFunctions } from 'vue-template-compiler'
import Vuex from 'vuex'

import { DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtMenu, DruxtMenuStore } from '../../src'
import DruxtMenuComponent from '../../src/components/DruxtMenu.vue'
import DruxtMenuItem from '../../src/components/DruxtMenuItem.vue'

const { baseUrl, drupal } = require('../../../../test/drupal')
const {
  NuxtFetch,
  setHydration,
  settle,
} = require('../../../../test/nuxt-fetch')

/**
 * The menu requests Drupal has had, decoded, oldest first.
 *
 * @return {string[]} The path and query of each request.
 */
export const menuRequests = () =>
  drupal
    .requests()
    .filter(({ path }) => /\/menu_(items|link_content)\//.test(path))
    .map(({ path, search }) => `${path}${decodeURIComponent(search)}`)

/**
 * A menu item, as both menu sources store it.
 *
 * @param {string} id - The ID.
 * @param {object} [attributes] - The attributes that differ.
 * @return {object} The menu item resource.
 */
export const menuItem = (id, attributes = {}) => ({
  id,
  type: 'menu_link_content--menu_link_content',
  attributes: {
    menu_name: 'main',
    parent: null,
    title: id,
    url: `/${id}`,
    ...attributes,
  },
})

/**
 * Mounts a page of a site that renders a DruxtMenu, with the package's own
 * components, a store and Vue Router.
 *
 * @param {object} [options] - The mount options.
 * @param {string} [options.url] - The URL the page opens at.
 * @param {object} [options.page] - The page component.
 * @param {object} [options.components] - The site's components, by name. Each can have a `template`.
 * @param {object} [options.settings] - The `druxt.settings` of the Nuxt config.
 * @param {object} [options.menu] - The DruxtMenu instance. By default one that reads JSON:API Menu Items from the mock.
 * @param {object} [options.auth] - The Nuxt auth module's instance.
 * @param {object} [options.hydrate] - The `store` and the menu's `data` of a page the server rendered. The menu then mounts with them and doesn't fetch.
 * @param {boolean} [options.isStatic] - Whether `nuxt generate` built the page.
 * @return {Promise<object>} The page's `root` wrapper, its `store`, `router` and `menus`, and `flush` to wait for its fetches.
 */
export const mountPage = async ({
  url = '/',
  page = { template: '<DruxtMenu name="main" />' },
  components = {},
  settings = {},
  menu,
  auth,
  hydrate,
  isStatic = false,
} = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.use(VueRouter)
  localVue.mixin(NuxtFetch)
  for (const component of [DruxtMenuComponent, DruxtMenuItem, DruxtWrapper]) {
    localVue.component(component.name, component)
  }
  localVue.component('NuxtLink', {
    extends: localVue.component('RouterLink'),
  })
  for (const [name, component] of Object.entries(components)) {
    // The test build of Vue has no compiler of its own.
    localVue.component(name, {
      ...component,
      ...(component.template ? compileToFunctions(component.template) : {}),
    })
  }

  const store = hydrate ? hydrate.store : new Vuex.Store()
  if (!hydrate) {
    DruxtStore({ store })
    store.$druxtMenu =
      menu || new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })
    DruxtMenuStore({ store })
  }
  store.app = { context: { error: () => {}, isStatic }, store }
  // The payload holds copies, never the store's own objects.
  if (hydrate) {
    const data = JSON.stringify(hydrate.data)
    setHydration((vm) =>
      vm.$options.name === 'DruxtMenu' ? JSON.parse(data) : undefined,
    )
  }

  const router = new VueRouter({
    mode: 'abstract',
    routes: [
      { path: '/es*', meta: { langcode: 'es' } },
      { path: '*', meta: { langcode: 'en' } },
    ],
  })
  await router.push(url)

  let root
  try {
    root = mount(page, {
      localVue,
      mocks: {
        $auth: auth,
        $druxt: { settings },
        $nuxt: { context: { isDev: false } },
      },
      router,
      store,
      stubs: ['DruxtDebug'],
    })
    await settle(localVue)
  } finally {
    setHydration(null)
  }

  return {
    root,
    router,
    store,
    flush: () => settle(localVue),
    get menus() {
      return root.findAllComponents({ name: 'DruxtMenu' }).wrappers
    },
  }
}

/**
 * Renders a page as the server does, and mounts it again from its payload as
 * the browser does.
 *
 * @param {object} [server] - The mount options on the server.
 * @param {object} [browser] - The mount options that differ in the browser.
 * @return {Promise<object>} The page in the browser.
 */
export const hydratePage = async (server = {}, browser = {}) => {
  const { root, store, menus } = await mountPage(server)
  const { component, model } = menus[0].vm.$data
  root.destroy()
  return mountPage({
    ...server,
    ...browser,
    hydrate: { store, data: { component, model } },
  })
}

const outlineOf = (list) =>
  [...list.children].map((item) => {
    const [link, children] = item.children
    return children ? [link.textContent, outlineOf(children)] : link.textContent
  })

/**
 * The titles a menu shows with its default markup. An item with children is
 * its title and an array of them.
 *
 * @param {object} menu - The DruxtMenu wrapper.
 * @return {Array} The titles.
 */
export const outline = (menu) =>
  outlineOf(menu.findComponent({ name: 'DruxtWrapper' }).element)
