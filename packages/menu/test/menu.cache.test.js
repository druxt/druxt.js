/**
 * @jest-environment node
 */
// Server renders against the Decoupled Drupal mock, so the server cache in the
// built druxt package is in use under the real Axios.
import { DruxtClient } from 'druxt'
import { DruxtMenu } from '../src/menu'
import { drupalServer } from '../../druxt/test/helpers/drupal'

const server = drupalServer()

// Each server request gets its own Axios instance, client and DruxtMenu.
// Menus are kept without `cache.content`.
const requestMenu = ({
  headers = {},
  cache = {},
  jsonApiMenuItems = true,
} = {}) => {
  const druxtClient = new DruxtClient(server.baseUrl, {
    axios: server.instance(headers),
    cache,
  })
  return new DruxtMenu(server.baseUrl, {
    druxtClient,
    menu: { jsonApiMenuItems },
  })
}
// The menu requests Drupal was asked for.
const asked = () =>
  server
    .requests()
    .filter(({ path }) => path.includes('/menu_'))
    .map(({ path }) => path)

describe('DruxtMenu server cache', () => {
  // Empties the built client's server cache.
  beforeEach(() => requestMenu().druxt.clearCache())

  test('a menu survives between requests', async () => {
    const first = await requestMenu().get('main')
    const second = await requestMenu().get('main')
    expect(asked()).toEqual(['/jsonapi/menu_items/main'])
    expect(second).toStrictEqual(first)
    expect(first.entities.length).toBeGreaterThan(0)

    // Another menu, other settings or another prefix still fetch.
    await requestMenu().get('footer')
    await requestMenu().get('main', { max_depth: 1 })
    await requestMenu().get('main', undefined, '/es')
    expect(asked()).toHaveLength(4)
  })

  test('a menu asked without a langcode is kept by the language it resolves to', async () => {
    // Clients that differ only in the default language, as `urlPrefix()` resolves it.
    const prefixes = { en: '', es: '/es' }
    const withDefault = (defaultLangcode) => {
      const menu = requestMenu()
      menu.druxt.urlPrefix = (prefix) => prefixes[prefix || defaultLangcode]
      return menu
    }
    await withDefault('en').get('main')
    await withDefault('es').get('main')
    expect(asked()).toEqual([
      '/jsonapi/menu_items/main',
      '/es/jsonapi/menu_items/main',
    ])

    // The same language asked for by its langcode shares the answer.
    await withDefault('en').get('main', undefined, 'es')
    expect(asked()).toHaveLength(2)
  })

  test('a menu of menu_link_content entities is kept too', async () => {
    await requestMenu({ jsonApiMenuItems: false }).get('main')
    await requestMenu({ jsonApiMenuItems: false }).get('main')
    expect(asked()).toEqual([
      expect.stringMatching(/\/jsonapi\/menu_link_content\/menu_link_content$/),
    ])
  })

  test('off without the cache option', async () => {
    await requestMenu({ cache: false }).get('main')
    await requestMenu({ cache: false }).get('main')
    expect(asked()).toHaveLength(2)
  })

  test('a signed-in request neither reads nor fills it', async () => {
    const headers = {
      Authorization: `Bearer ${server.drupal.tokenFor('admin').access}`,
    }
    await requestMenu({ headers }).get('main')
    await requestMenu().get('main')
    await requestMenu({ headers }).get('main')
    await requestMenu().get('main')
    expect(asked()).toHaveLength(3)
  })

  test('an interceptor that signs menu requests only keeps them out', async () => {
    const Authorization = `Bearer ${server.drupal.tokenFor('admin').access}`
    const signing = () => {
      const menu = requestMenu()
      menu.druxt.axios.interceptors.request.use(async (config) => {
        if (config.url.includes('/menu_items/'))
          config.headers.Authorization = Authorization
        return config
      })
      return menu
    }
    await signing().get('main')
    await signing().get('main')
    expect(asked()).toHaveLength(2)
  })

  test('a failed fetch leaves an earlier menu in place', async () => {
    const first = await requestMenu().get('main')
    server.answers.fail = { '/menu_items/footer': 500 }
    expect((await requestMenu().get('footer')).entities).toStrictEqual([])
    expect(await requestMenu().get('main')).toStrictEqual(first)
    expect(asked()).toEqual([
      '/jsonapi/menu_items/main',
      '/jsonapi/menu_items/footer',
    ])
  })

  test('a failed fetch is asked for again by the same client', async () => {
    const menu = requestMenu()
    server.answers.fail = { '/menu_items/main': 500 }
    expect((await menu.get('main')).entities).toStrictEqual([])
    server.answers.fail = {}
    expect((await menu.get('main')).entities.length).toBeGreaterThan(0)
  })

  test('a menu fetched before a clear is not kept after it', async () => {
    const menu = requestMenu()
    await menu.druxt.getIndex()
    server.answers.delay = 50
    const inFlight = menu.get('main')
    await new Promise((resolve) => setTimeout(resolve, 20))
    menu.druxt.clearCache()
    await inFlight
    server.answers.delay = 0
    await requestMenu().get('main')
    expect(asked()).toHaveLength(2)
  })

  test('a clear while the index is fetched does not fail the menu', async () => {
    const menu = requestMenu()
    server.answers.delay = 50
    const inFlight = menu.get('main')
    await new Promise((resolve) => setTimeout(resolve, 20))
    menu.druxt.clearCache()
    const { entities } = await inFlight
    expect(entities.length).toBeGreaterThan(0)
  })

  test('a prefix that names the prototype adds nothing to every object', async () => {
    const druxtClient = {
      options: { endpoint: '/jsonapi' },
      index: {},
      getIndex: async () => ({}),
      getCollectionAll: jest.fn(async () => [{ data: [] }]),
    }
    const menu = new DruxtMenu(server.baseUrl, {
      druxtClient,
      menu: { jsonApiMenuItems: true },
    })
    try {
      await menu.get('main', undefined, '__proto__')
      expect({}['menu_items--main']).toBeUndefined()
    } finally {
      delete Object.prototype['menu_items--main']
    }
  })

  // Every name an object inherits, as a prefix is read as a key of the index.
  // The index has no prototype, so each is a prefix Drupal doesn't serve.
  test.each(Object.getOwnPropertyNames(Object.prototype))(
    'a prefix of %s fails like any prefix Drupal lacks',
    async (prefix) => {
      const inherited = Object.getOwnPropertyNames(Object.prototype)
      await expect(
        requestMenu().get('main', undefined, prefix),
      ).rejects.toThrow(`${prefix}/jsonapi`)
      expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(inherited)
      expect(Object.keys(Object)).toEqual([])
    },
  )

  test('a client without the cache area option still works', async () => {
    // An older druxt, whose getCollectionAll() takes no cache area.
    const druxtClient = {
      options: { endpoint: '/jsonapi' },
      index: {},
      async getIndex(resource, prefix) {
        this.index[prefix] = this.index[prefix] || {}
        return this.index[prefix]
      },
      getCollectionAll: jest.fn(async () => [
        { data: [{ id: 'a', attributes: { url: '/', title: 'Home' } }] },
      ]),
    }
    const menu = new DruxtMenu(server.baseUrl, {
      druxtClient,
      menu: { jsonApiMenuItems: true },
    })
    expect((await menu.get('main')).entities).toHaveLength(1)
    expect(druxtClient.getCollectionAll.mock.calls[0][3]).toEqual({
      cacheArea: 'menu',
    })
  })
})
