import 'regenerator-runtime/runtime'

import { DruxtMenuMixin } from '../../src'
import {
  menuItem,
  menuRequests,
  mountPage,
  outline,
} from '../helpers/mountMenu'

// What a DruxtMenu gives its wrapper component, and takes from it.

const wrapperOf = (menu, name) => menu.findComponent({ name })

describe('the wrapper component', () => {
  const wrapper = (name) => ({ name, render: (h) => h('nav') })
  const names = ['DruxtMenuDefault', 'DruxtMenuMain', 'DruxtMenuMainEn']

  test.each([
    ['the menu in its language', names, 'DruxtMenuMainEn'],
    ['the menu', names.slice(0, 2), 'DruxtMenuMain'],
    ['any menu', names.slice(0, 1), 'DruxtMenuDefault'],
  ])('is the one for %s', async (_, registered, expected) => {
    const { menus } = await mountPage({
      components: Object.fromEntries(
        registered.map((name) => [name, wrapper(name)]),
      ),
    })
    expect(menus[0].vm.component.is).toBe(expected)
    expect(wrapperOf(menus[0], expected).exists()).toBe(true)
  })

  test('on DruxtMenuMixin gets the items, the parent ID and the language', async () => {
    const { menus } = await mountPage({
      components: {
        DruxtMenuMain: {
          name: 'DruxtMenuMain',
          mixins: [DruxtMenuMixin],
          render: (h) => h('nav'),
        },
      },
      menu: {
        get: async () => ({
          entities: [
            menuItem('about', { parent: 'home' }),
            menuItem('team', { parent: 'about' }),
          ],
        }),
      },
      page: { template: '<DruxtMenu name="main" parent-id="home" />' },
    })

    const items = [
      {
        entity: menuItem('about', { parent: 'home' }),
        children: [
          { entity: menuItem('team', { parent: 'about' }), children: [] },
        ],
      },
    ]
    const { vm } = wrapperOf(menus[0], 'DruxtMenuMain')
    expect(vm.$props).toStrictEqual({
      items,
      langcode: 'en',
      parentId: 'home',
      value: items,
    })
    // All of them are props, so none is left as an attribute.
    expect(vm.$attrs).toStrictEqual({})
  })

  test('gives each item the attributes on its slot', async () => {
    const { root } = await mountPage({
      components: {
        DruxtMenuMain: {
          template: '<ul><slot role="menuitem" title="Main" /></ul>',
        },
      },
    })
    expect(
      root
        .findAll('ul > li[role="menuitem"][title="Main"]')
        .wrappers.map(({ element }) => element.textContent),
    ).toStrictEqual(['Home', 'Articles', 'Recipes'])
  })

  test('is not needed for the attributes on the menu to reach each item', async () => {
    const { root } = await mountPage({
      page: { template: '<DruxtMenu name="main" role="menuitem" />' },
    })
    expect(root.findAll('li[role="menuitem"]')).toHaveLength(3)
  })
})

describe('the items', () => {
  // A wrapper that shows the first item only.
  const components = {
    DruxtMenuMain: {
      name: 'DruxtMenuMain',
      mixins: [DruxtMenuMixin],
      methods: {
        first() {
          this.$emit('input', this.value.slice(0, 1))
        },
      },
      template: '<ul><slot /></ul>',
    },
  }
  const shown = (menu) =>
    menu.findAll('li').wrappers.map(({ element }) => element.textContent)

  test('a wrapper writes render until the menu is read again', async () => {
    const { flush, menus, store } = await mountPage({ components })
    const [menu] = menus
    expect(shown(menu)).toStrictEqual(['Home', 'Articles', 'Recipes'])
    const wrapper = wrapperOf(menu, 'DruxtMenuMain')

    wrapper.vm.first()
    await flush()
    expect(shown(menu)).toStrictEqual(['Home'])
    expect(wrapper.vm.value).toHaveLength(1)
    expect(menuRequests()).toHaveLength(1)

    store.dispatch('druxt/clearCache')
    await flush()
    expect(shown(menu)).toStrictEqual(['Home', 'Articles', 'Recipes'])
  })

  test('a wrapper writes reach the v-model of the page', async () => {
    const { flush, menus, root } = await mountPage({
      components,
      page: {
        data: () => ({ items: null }),
        template: '<DruxtMenu v-model="items" name="main" />',
      },
    })
    wrapperOf(menus[0], 'DruxtMenuMain').vm.first()
    await flush()
    expect(
      root.vm.items.map(({ entity }) => entity.attributes.title),
    ).toStrictEqual(['Home'])
  })

  test('given by v-model render without a request, and follow a change', async () => {
    const item = (title) => ({ entity: menuItem(title), children: [] })
    const { flush, menus, root } = await mountPage({
      page: {
        data: () => ({ items: [item('one'), item('two')] }),
        template: '<DruxtMenu v-model="items" name="main" />',
      },
    })
    expect(outline(menus[0])).toStrictEqual(['one', 'two'])

    root.vm.items = [item('three')]
    await flush()
    expect(outline(menus[0])).toStrictEqual(['three'])
    expect(menuRequests()).toStrictEqual([])
  })
})

describe('the query settings', () => {
  const resource = 'menu_link_content--menu_link_content'
  const required = 'menu_name,parent,title,url,weight'
  const fields = async ({ site = {}, wrapper = {} }) => {
    await mountPage({
      components: {
        DruxtMenuMain: {
          druxt: { query: wrapper },
          render: (h) => h('nav'),
        },
      },
      settings: { menu: { query: site } },
    })
    const [request] = menuRequests().slice(-1)
    return new URLSearchParams(request.split('?')[1]).get(`fields[${resource}]`)
  }

  test("are the site's", async () => {
    expect(await fields({ site: { requiredOnly: true } })).toBe(required)
  })

  test("are the wrapper's", async () => {
    expect(await fields({ wrapper: { fields: ['options'] } })).toBe(
      `options,${required}`,
    )
  })

  test("take each key from the wrapper before the site's, and a list replaces a list", async () => {
    expect(
      await fields({
        site: { fields: ['description'], requiredOnly: true },
        wrapper: { fields: ['options'] },
      }),
    ).toBe(`options,${required}`)
    expect(
      await fields({
        site: { fields: ['description'] },
        wrapper: { requiredOnly: true },
      }),
    ).toBe(`description,${required}`)
    expect(
      await fields({
        site: { requiredOnly: true },
        wrapper: { requiredOnly: false },
      }),
    ).toBe(null)
  })
})
