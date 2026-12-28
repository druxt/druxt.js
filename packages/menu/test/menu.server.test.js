/**
 * @jest-environment node
 */
// Menu reads on the server, against the Decoupled Drupal mock under the real
// Axios.
import { DruxtClient } from 'druxt'
import { DruxtMenu } from '../src/menu'
import { drupalServer } from '../../druxt/test/helpers/drupal'

const server = drupalServer()

const asked = () =>
  server
    .requests()
    .filter(({ path }) => path.includes('/menu_'))
    .map(({ path }) => path)

test.each([403, 404])(
  'menu link content that Drupal answers with a %s is asked for again',
  async (status) => {
    const druxtClient = new DruxtClient(server.baseUrl, {
      axios: server.instance(),
      cache: false,
    })
    const menu = new DruxtMenu(server.baseUrl, { druxtClient })

    server.answers.fail = { '/menu_link_content/': status }
    await expect(menu.get('main')).rejects.toMatchObject({
      response: { status },
    })

    // The same instance reads the menu once Drupal answers, and keeps it, as
    // empty as it is.
    server.answers.fail = {}
    expect(await menu.get('main')).toStrictEqual({ entities: [] })
    expect(await menu.get('main')).toStrictEqual({ entities: [] })
    expect(asked()).toHaveLength(2)
  },
)

test('a menu that the JSON:API index does not list is read below the endpoint', async () => {
  const druxtClient = {
    options: { endpoint: '/api' },
    index: { '/es': {} },
    getIndex: async () => {},
    getCollectionAll: async () => [],
    urlPrefix: (langcode) => `/${langcode}`,
  }
  const menu = new DruxtMenu(server.baseUrl, {
    druxtClient,
    menu: { jsonApiMenuItems: true },
  })
  await menu.get('main', undefined, 'es')
  expect(druxtClient.index['/es']['menu_items--main'].href).toBe(
    '/es/api/menu_items/main',
  )
})
