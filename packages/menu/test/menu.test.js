import { recordedMenu } from './helpers/recordedMenus'

let DruxtMenu, mockAxios

jest.mock('axios')

const baseUrl = 'https://api.umami.demo.druxtjs.org'

describe('DruxtMenu class', () => {
  beforeEach(() => {
    // Reset module registry to clear the menu results cache.
    jest.resetModules()
    mockAxios = require('axios').default
    DruxtMenu = require('../src').DruxtMenu
    // These tests describe the server, where results are kept per client.
    require('../src/menu').runtime.isServer = () => true
  })

  test('constructor', () => {
    // Throw error if 'baseUrl' not provided.
    expect(() => {
      new DruxtMenu()
    }).toThrow("The 'baseUrl' parameter is required.")

    // Ensure class type.
    expect(new DruxtMenu(baseUrl)).toBeInstanceOf(DruxtMenu)

    // Use an injected DruxtClient instance.
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl)
    const menu = new DruxtMenu(baseUrl, { druxtClient })
    expect(menu.druxt).toStrictEqual(druxtClient)
  })

  test('buildQuery', () => {
    const menu = new DruxtMenu(baseUrl)
    const resource = 'menu_link_content--menu_link_content'

    expect(menu.buildQuery(resource, 'main', []).getQueryString()).toBe(
      'filter%5Benabled%5D=1&filter%5Bmenu_name%5D=main',
    )

    expect(
      menu
        .buildQuery(resource, 'main', ['id'], { requiredOnly: true })
        .getQueryString(),
    ).toBe(
      'filter%5Benabled%5D=1&filter%5Bmenu_name%5D=main&fields%5Bmenu_link_content--menu_link_content%5D=id',
    )

    expect(
      menu
        .buildQuery(resource, 'main', ['id'], { fields: ['title'] })
        .getQueryString(),
    ).toBe(
      'filter%5Benabled%5D=1&filter%5Bmenu_name%5D=main&fields%5Bmenu_link_content--menu_link_content%5D=title%2Cid',
    )
  })

  test('get - getMenuLinkContent', async () => {
    const menu = new DruxtMenu(baseUrl, {})

    // TODO - Add mock test data, Umami Profile has none.
    expect((await menu.get('main')).entities.length).toBe(0)
  })

  test('get - getMenuLinkContent sets url from link.resolvable_uri', async () => {
    const menu = recordedMenu()
    const { entities } = await menu.get('footer')
    expect(
      entities.map(({ attributes }) => [attributes.title, attributes.url]),
    ).toStrictEqual([
      ['Tutorials', '/tutorials'],
      ['How-to guides', '/how-to'],
      ['Modules', '/modules'],
      ['API reference', '/api'],
      ['GitHub', 'https://github.com/druxt/druxt.js'],
      ['Discord', 'https://discord.druxtjs.org'],
      ['Druxt on Drupal.org', 'https://www.drupal.org/project/druxt'],
    ])
  })

  test('get - getMenuLinkContent keeps <nolink> empty', async () => {
    const menu = recordedMenu()
    const { entities } = await menu.get('probe')
    expect(
      entities.map(({ attributes }) => [attributes.title, attributes.url]),
    ).toStrictEqual([
      ['Concepts', '/explanation'],
      ['Architecture', '/explanation/architecture'],
      ['Draft child', '/node/39'],
      ['API', '/api'],
      ['Component resolution', '/explanation/component-resolution'],
      ['GitHub', 'https://github.com/druxt/druxt.js'],
      ['Section heading', ''],
    ])
  })

  test('get - getJsonApiMenuItems keeps the url Drupal generated', async () => {
    const jsonApiMenu = recordedMenu({ jsonApiMenuItems: true })
    const { entities } = await jsonApiMenu.get('probe')
    expect(
      entities.map(({ attributes }) => [attributes.title, attributes.url]),
    ).toStrictEqual([
      ['Concepts', '/explanation'],
      ['Architecture', '/explanation/architecture'],
      ['Component resolution', '/explanation/component-resolution'],
      ['API', '/api'],
      ['GitHub', 'https://github.com/druxt/druxt.js'],
      ['Section heading', ''],
    ])
  })

  test('get - getJsonApiMenuItems', async () => {
    const jsonApiMenu = new DruxtMenu(baseUrl, {
      menu: { jsonApiMenuItems: true },
    })

    // Ensure main menu returns three items.
    expect((await jsonApiMenu.get('main')).entities.length).toBe(3)

    // Ensure a non-existent menu returns no items.
    expect((await jsonApiMenu.get('error')).entities.length).toBe(0)

    // TODO - Add mock test data, Umami Profile doesn't have deep enough menu items.
    const settings = {
      max_depth: 3,
      min_depth: 2,
      parent: 'taxonomy_menu.menu_link:taxonomy_menu.menu_link.catalog.31',
    }
    await jsonApiMenu.get('catalog', settings)
    // expect((await jsonApiMenu.get('catalog', settings)).entities.length).toBe(3)
  })

  test('get - getMenuLinkContent without the resource in the index', async () => {
    const menu = new DruxtMenu(baseUrl, {})
    jest.spyOn(menu.druxt, 'getIndex').mockResolvedValue(false)

    expect((await menu.get('main')).entities).toStrictEqual([])
  })

  test.each([false, true])(
    'get - keeps valid items from incomplete collections (jsonApiMenuItems: %s)',
    async (jsonApiMenuItems) => {
      const prefix = '/es'
      const resource = jsonApiMenuItems
        ? 'menu_items--main'
        : 'menu_link_content--menu_link_content'
      const indexed = { href: '/es/jsonapi/custom-menu' }
      const first = { id: 'home', attributes: { url: '/es' } }
      const last = {
        id: 'about',
        attributes: { url: '/es/about', parent: 'home' },
      }
      const index = { [prefix]: { [resource]: indexed } }
      const druxtClient = {
        options: { endpoint: '/jsonapi' },
        index,
        getIndex: jest.fn(async () => index[prefix]),
        getCollectionAll: jest.fn(async () => [
          { data: [first] },
          false,
          {},
          { data: [last] },
        ]),
      }
      const menu = new DruxtMenu(baseUrl, {
        druxtClient,
        menu: { jsonApiMenuItems },
      })

      const { entities } = await menu.get('main', undefined, prefix)
      expect(entities.map(({ id }) => id)).toEqual(['home', 'about'])
      expect(druxtClient.getCollectionAll).toHaveBeenCalledWith(
        resource,
        expect.anything(),
        prefix,
        { cacheArea: 'menu' },
      )
      if (jsonApiMenuItems) {
        expect(index[prefix][resource].href).toBe('/es/jsonapi/custom-menu')
        expect(
          entities.map(({ attributes: { link, parent } }) => [
            link.uri,
            parent,
          ]),
        ).toEqual([
          ['internal:/es', null],
          ['internal:/es/about', 'home'],
        ])
      }
    },
  )

  test('get - concurrent requests share one fetch', async () => {
    const menu = new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })
    menu.getJsonApiMenuItems = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ entities: [] })

    // A failed request is not cached, so the next call fetches again.
    await expect(menu.get('main')).rejects.toThrow('offline')
    await Promise.all([menu.get('main'), menu.get('main')])
    expect(menu.getJsonApiMenuItems).toHaveBeenCalledTimes(2)
  })

  test('get - settings that build the same query share one fetch', async () => {
    const menu = new DruxtMenu(baseUrl, {})
    menu.getMenuLinkContent = jest.fn(async () => ({ entities: [] }))

    // Depth and parent settings don't filter a menu_link_content query.
    await menu.get('docs', { requiredOnly: true })
    await menu.get('docs', {
      requiredOnly: true,
      max_depth: 0,
      min_depth: 0,
      parent: null,
    })
    await menu.get('docs', { requiredOnly: true, max_depth: 2 })
    expect(menu.getMenuLinkContent).toHaveBeenCalledTimes(1)

    await menu.get('docs', { fields: ['title'] })
    expect(menu.getMenuLinkContent).toHaveBeenCalledTimes(2)
  })

  test('get - the fetch sends the query the key was built from, whatever the settings become meanwhile', async () => {
    const menu = new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })
    const settings = { requiredOnly: true }
    const keyed = menu
      .buildJsonApiMenuItemsQuery('main', settings)
      .getQueryString()
    // The settings change while the fetch waits on the index.
    menu.druxt.getIndex = jest.fn(async () => {
      menu.druxt.index[undefined] = {}
      settings.max_depth = 5
    })
    menu.druxt.getCollectionAll = jest.fn(async () => [])

    await menu.get('main', settings)
    expect(menu.druxt.getCollectionAll).toHaveBeenCalledTimes(1)
    expect(menu.druxt.getCollectionAll.mock.calls[0][1].getQueryString()).toBe(
      keyed,
    )
  })

  test('get - JSON:API Menu Items settings key on the filters they add', async () => {
    const menu = new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })
    menu.getJsonApiMenuItems = jest.fn(async () => ({ entities: [] }))

    await menu.get('main', { requiredOnly: true })
    await menu.get('main', {
      requiredOnly: true,
      max_depth: 0,
      min_depth: 0,
      parent: null,
    })
    expect(menu.getJsonApiMenuItems).toHaveBeenCalledTimes(1)

    await menu.get('main', { requiredOnly: true, max_depth: 2 })
    await menu.get('main', { requiredOnly: true, max_depth: '2' })
    expect(menu.getJsonApiMenuItems).toHaveBeenCalledTimes(2)
  })

  test('get - cached per client and method', async () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl)
    const menuA = new DruxtMenu(baseUrl, {
      druxtClient,
      menu: { jsonApiMenuItems: true },
    })
    const menuB = new DruxtMenu(baseUrl, { druxtClient })
    const menuC = new DruxtMenu('https://other.example.com', {
      menu: { jsonApiMenuItems: true },
    })
    for (const menu of [menuA, menuB, menuC]) {
      menu.getJsonApiMenuItems = jest.fn(async () => ({ entities: [] }))
      menu.getMenuLinkContent = jest.fn(async () => ({ entities: [] }))
    }

    // The same client with a different method is a different entry.
    await menuA.get('main')
    await menuB.get('main')
    expect(menuA.getJsonApiMenuItems).toHaveBeenCalledTimes(1)
    expect(menuB.getMenuLinkContent).toHaveBeenCalledTimes(1)

    // Another client never sees the first client's results.
    await menuC.get('main')
    expect(menuC.getJsonApiMenuItems).toHaveBeenCalledTimes(1)
  })

  test('get - cached per process', async () => {
    const jsonApiMenu = new DruxtMenu(baseUrl, {
      menu: { jsonApiMenuItems: true },
    })

    await jsonApiMenu.get('main')
    const calls = mockAxios.get.mock.calls.length
    expect(calls).toBeGreaterThan(0)

    // A second get for the same menu makes no further requests.
    const result = await jsonApiMenu.get('main')
    expect(result.entities.length).toBe(3)
    expect(mockAxios.get.mock.calls.length).toBe(calls)
  })

  test('get - in a browser, a menu is shared only while its request is in flight', async () => {
    require('../src/menu').runtime.isServer = () => false
    const menu = new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })

    // Components asking at once share one request.
    await Promise.all([menu.get('main'), menu.get('main')])
    const calls = mockAxios.get.mock.calls.length

    // After a login the same client asks again, and gets the signed-in menu.
    menu.druxt.axios.defaults.headers.common.Authorization = 'Bearer signed-in'
    await menu.get('main')
    expect(mockAxios.get.mock.calls.length).toBeGreaterThan(calls)
  })

  test('get - in a browser, a failed request is dropped without an unhandled rejection', async () => {
    require('../src/menu').runtime.isServer = () => false
    const menu = new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })
    menu.getJsonApiMenuItems = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ entities: [] })
    await expect(menu.get('main')).rejects.toThrow('offline')
    await menu.get('main')
    expect(menu.getJsonApiMenuItems).toHaveBeenCalledTimes(2)
  })

  test('get - fetches again after the client cache is cleared', async () => {
    const menu = new DruxtMenu(baseUrl, { menu: { jsonApiMenuItems: true } })
    menu.getJsonApiMenuItems = jest.fn(async () => ({ entities: [] }))
    await menu.get('main')
    await menu.get('main')
    expect(menu.getJsonApiMenuItems).toHaveBeenCalledTimes(1)
    menu.druxt.clearCache()
    await menu.get('main')
    expect(menu.getJsonApiMenuItems).toHaveBeenCalledTimes(2)
  })
})
