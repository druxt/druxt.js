import 'regenerator-runtime/runtime'

import {
  menuItem,
  menuRequests,
  mountPage,
  outline,
} from '../helpers/mountMenu'
import { recordedMenu } from '../helpers/recordedMenus'

// The items a DruxtMenu renders, from each menu source.

// The ID of the recorded menu's Concepts link, which has children.
const concepts = 'menu_link_content:3c33cc68-68a3-4f2f-aa5a-50318b229d6a'

const jsonApiMenuItems = [
  'JSON:API Menu Items',
  { jsonApiMenuItems: true },
  ['Architecture', 'Component resolution'],
]
// This source has the link to a draft too.
const menuLinkContent = [
  'menu link content',
  { jsonApiMenuItems: false },
  ['Architecture', 'Draft child', 'Component resolution'],
]

// A page with one menu.
const pageOf = (attributes) => ({
  template: `<DruxtMenu ${attributes} />`,
})

describe.each([jsonApiMenuItems, menuLinkContent])(
  'a menu read from %s',
  (_, options, children) => {
    test('renders its links in the order Drupal sent, each below its parent', async () => {
      const { menus } = await mountPage({
        menu: recordedMenu(options),
        page: pageOf('name="probe"'),
      })
      expect(outline(menus[0])).toStrictEqual([
        ['Concepts', children],
        'API',
        'GitHub',
        'Section heading',
      ])
    })

    test('renders the levels its depth allows', async () => {
      const { menus } = await mountPage({
        menu: recordedMenu(options),
        page: pageOf('name="probe" :depth="1"'),
      })
      expect(outline(menus[0])).toStrictEqual([
        'Concepts',
        'API',
        'GitHub',
        'Section heading',
      ])
    })

    test('renders the links below its parent-id', async () => {
      const { menus } = await mountPage({
        menu: recordedMenu(options),
        page: pageOf(`name="probe" parent-id="${concepts}"`),
      })
      expect(outline(menus[0])).toStrictEqual(children)
    })
  },
)

test('links of one weight keep the order Drupal sent', async () => {
  // Drupal sorts by weight, then by title as its own collation has it.
  const entities = ['zebra', 'Apple', 'éclair', 'mango'].map((title, index) =>
    menuItem(`link-${9 - index}`, { title, weight: 0 }),
  )
  const { menus } = await mountPage({
    menu: { get: async () => ({ entities }) },
  })
  expect(outline(menus[0])).toStrictEqual(['zebra', 'Apple', 'éclair', 'mango'])
})

test('two menus on a page each render their own links', async () => {
  const { menus } = await mountPage({
    menu: recordedMenu({ jsonApiMenuItems: true }),
    page: {
      template:
        '<div><DruxtMenu name="footer" :depth="1" /><DruxtMenu name="probe" :depth="1" /></div>',
    },
  })
  expect(outline(menus[0])).toStrictEqual([
    'Tutorials',
    'How-to guides',
    'Modules',
    'API reference',
    'GitHub',
    'Discord',
    'Druxt on Drupal.org',
  ])
  expect(outline(menus[1])).toStrictEqual([
    'Concepts',
    'API',
    'GitHub',
    'Section heading',
  ])
})

describe('the request to JSON:API Menu Items', () => {
  const filters = async (attributes) => {
    await mountPage({ page: pageOf(attributes) })
    const [request] = menuRequests()
    const query = new URLSearchParams(request.split('?')[1])
    return ['max_depth', 'min_depth', 'parent'].map((name) =>
      query.get(`filter[${name}]`),
    )
  }

  test('has the max-depth, min-depth and parent-id of the menu', async () => {
    expect(
      await filters(
        'name="main" :max-depth="3" :min-depth="2" parent-id="standard.front_page"',
      ),
    ).toStrictEqual(['3', '2', 'standard.front_page'])
  })

  test('has the depth of a menu with no max-depth', async () => {
    expect(await filters('name="main" :depth="1"')).toStrictEqual([
      '1',
      null,
      null,
    ])
  })

  test('has the max-depth of a menu that renders fewer levels', async () => {
    expect(
      await filters('name="main" :depth="1" :max-depth="4"'),
    ).toStrictEqual(['4', null, null])
  })
})

describe('the language', () => {
  const english = ['Home', 'Articles', 'Recipes']
  const spanish = ['Inicio', 'Artículos', 'Recetas']

  test("is the route's, and a menu follows it", async () => {
    const { flush, menus, router } = await mountPage({ url: '/' })
    expect(outline(menus[0])).toStrictEqual(english)

    await router.push('/es')
    await flush()
    expect(outline(menus[0])).toStrictEqual(spanish)

    // Both languages stay in the store.
    await router.push('/')
    await flush()
    expect(outline(menus[0])).toStrictEqual(english)
    expect(menuRequests().map((path) => path.split('?')[0])).toStrictEqual([
      '/en/jsonapi/menu_items/main',
      '/es/jsonapi/menu_items/main',
    ])
  })

  test('can differ between two menus on a page', async () => {
    const { menus } = await mountPage({
      page: {
        template:
          '<div><DruxtMenu langcode="es" /><DruxtMenu langcode="en" /></div>',
      },
    })
    expect(outline(menus[0])).toStrictEqual(spanish)
    expect(outline(menus[1])).toStrictEqual(english)
  })
})
