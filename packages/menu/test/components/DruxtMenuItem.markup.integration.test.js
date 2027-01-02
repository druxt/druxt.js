import 'regenerator-runtime/runtime'

import DruxtMenuComponent from '../../src/components/DruxtMenu.vue'
import { mountPage, outline } from '../helpers/mountMenu'
import { recordedMenu } from '../helpers/recordedMenus'

// The markup of a menu's items, from the props and the slots of the menu.

const mountProbe = (options) =>
  mountPage({ menu: recordedMenu({ jsonApiMenuItems: true }), ...options })

const titles = (elements) =>
  elements.wrappers.map(({ element }) => element.children[0].textContent)

test('items render in the elements and classes the menu gives them', async () => {
  const { root } = await mountProbe({
    page: {
      template: `
        <DruxtMenu
          name="probe"
          item-class="leaf"
          item-component="dd"
          parent-class="branch"
          parent-component="section"
          parent-wrapper-component="dl"
        />`,
    },
  })

  expect(titles(root.findAll('section.branch'))).toStrictEqual(['Concepts'])
  expect(titles(root.findAll('section.branch > dl > dd.leaf'))).toStrictEqual([
    'Architecture',
    'Component resolution',
  ])
  expect(titles(root.findAll('dd.leaf'))).toStrictEqual([
    'Architecture',
    'Component resolution',
    'API',
    'GitHub',
    'Section heading',
  ])
  expect(root.find('li, ul').exists()).toBe(false)
})

describe('the active trail', () => {
  const page = { template: '<DruxtMenu name="probe" item-class="leaf" />' }

  test('marks the link to the page and the links above it', async () => {
    const { flush, menus, root, router } = await mountProbe({
      page,
      url: '/explanation/architecture',
    })
    expect(menus[0].vm.trail).toStrictEqual([
      '/explanation',
      '/explanation/architecture',
    ])
    expect(titles(root.findAll('.active-trail'))).toStrictEqual([
      'Concepts',
      'Architecture',
    ])
    // The active class is beside the item's own.
    expect(titles(root.findAll('.leaf.active-trail'))).toStrictEqual([
      'Architecture',
    ])

    // And follows the route.
    await router.push('/api')
    await flush()
    expect(titles(root.findAll('.active-trail'))).toStrictEqual(['API'])
  })

  test('is by whole path segments, below a link of the menu too', async () => {
    const { root, router, flush } = await mountProbe({
      page,
      url: '/api/packages/menu',
    })
    expect(titles(root.findAll('.active-trail'))).toStrictEqual(['API'])

    await router.push('/apis')
    await flush()
    expect(root.find('.active-trail').exists()).toBe(false)
  })
})

describe('slots', () => {
  test("a menu's item slot renders each item without children, at every level", async () => {
    const { root } = await mountProbe({
      page: {
        template: `
          <DruxtMenu name="probe" item-class="leaf">
            <template #item="{ active, classes, item, to }">
              <li class="custom" :data-active="String(active)" :data-classes="classes" :data-path="to.path">
                <b>{{ item.entity.attributes.title }}</b>
              </li>
            </template>
          </DruxtMenu>`,
      },
      url: '/api',
    })
    const items = root
      .findAll('.custom')
      .wrappers.map(({ element }) => [
        element.textContent.trim(),
        element.dataset.active,
        element.dataset.classes,
        element.dataset.path,
      ])
    expect(items).toStrictEqual([
      ['Architecture', 'false', 'leaf', '/explanation/architecture'],
      [
        'Component resolution',
        'false',
        'leaf',
        '/explanation/component-resolution',
      ],
      ['API', 'true', 'leaf active-trail', '/api'],
      // Neither has a page of the frontend's to go to.
      ['GitHub', 'false', 'leaf', undefined],
      ['Section heading', 'false', 'leaf', undefined],
    ])
    // The item with children keeps the default markup.
    expect(root.findAll('li > ul > .custom')).toHaveLength(2)
  })

  test("a menu's parent slot renders each item with children", async () => {
    const { root } = await mountProbe({
      page: {
        template: `
          <DruxtMenu name="probe">
            <template #parent="{ item }">
              <details>
                <summary>{{ item.entity.attributes.title }}</summary>
                <DruxtMenuItem v-for="child in item.children" :key="child.entity.id" :item="child" />
              </details>
            </template>
          </DruxtMenu>`,
      },
    })
    expect(root.findAll('details')).toHaveLength(1)
    expect(root.find('details > summary').text()).toBe('Concepts')
    expect(titles(root.findAll('details > li'))).toStrictEqual([
      'Architecture',
      'Component resolution',
    ])
    expect(titles(root.findAll('div > li'))).toStrictEqual([
      'API',
      'GitHub',
      'Section heading',
    ])
  })
})

test('items render in a component that extends DruxtMenu', async () => {
  const { root } = await mountProbe({
    components: { SiteMenu: { name: 'SiteMenu', extends: DruxtMenuComponent } },
    page: { template: '<SiteMenu name="probe" :depth="1" />' },
  })
  expect(outline(root.findComponent({ name: 'SiteMenu' }))).toStrictEqual([
    'Concepts',
    'API',
    'GitHub',
    'Section heading',
  ])
})
