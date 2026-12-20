/**
 * @jest-environment node
 */
// A server render against the Decoupled Drupal mock, so the server cache in
// the built druxt package is in use under the real Axios.
import { DruxtClient } from 'druxt'
import { DruxtRouter } from '../src'
import { drupalServer } from '../../druxt/test/helpers/drupal'

const server = drupalServer()

// Each server request gets its own Axios instance, and so its own client and router.
const requestRouter = ({ cache = { content: true } } = {}) => {
  const druxtClient = new DruxtClient(server.baseUrl, {
    axios: server.instance(),
    cache,
  })
  return new DruxtRouter(server.baseUrl, { druxtClient })
}
const lookups = () =>
  server
    .requests()
    .filter(({ path }) => path === '/router/translate-path')
    .map(({ path, search }) => `${path}${search}`)

describe('DruxtRouter content cache', () => {
  // Empties the built client's server cache.
  beforeEach(() => requestRouter().druxt.clearCache())

  test('a route lookup is answered from the server cache on the next server request', async () => {
    const first = await requestRouter().getRoute('/')
    const second = await requestRouter().getRoute('/')
    expect(lookups()).toStrictEqual(['/router/translate-path?path=/'])
    expect(second).toStrictEqual(first)
  })

  test('a path Drupal cannot resolve is asked again', async () => {
    // The router reports a 404 as an error once the lookup is back.
    await expect(requestRouter().getRoute('/missing')).rejects.toThrow('404')
    await expect(requestRouter().getRoute('/missing')).rejects.toThrow('404')
    expect(lookups()).toHaveLength(2)
  })

  test('off unless cache.content is set', async () => {
    await requestRouter({ cache: {} }).getRoute('/')
    await requestRouter({ cache: {} }).getRoute('/')
    expect(lookups()).toHaveLength(2)
  })
})
