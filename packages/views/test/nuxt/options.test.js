import { DruxtViewsNuxtModule } from '../../src/nuxt'

jest.mock('../../src/nuxt/storybook')

// Installs the module with options given inline, as
// `modules: [['druxt-views', options]]` does.
const install = async (moduleOptions, options = {}) => {
  const nuxt = {
    addModule: jest.fn(),
    addPlugin: jest.fn(),
    nuxt: { hook: jest.fn() },
    options: { modules: [], router: {}, ...options },
  }
  await DruxtViewsNuxtModule.call(nuxt, moduleOptions)
  return nuxt
}

const baseUrl = 'https://api.umami.demo.druxtjs.org'

describe('options given inline', () => {
  test('reach the druxt module', async () => {
    const query = { bypassCache: true }
    const { addModule } = await install({ baseUrl, query })

    const [name, options] = addModule.mock.calls[0][0]
    expect(name).toBe('druxt')
    expect(options.baseUrl).toBe(baseUrl)
    expect(options.views.query).toStrictEqual(query)
    expect(addModule).toHaveBeenCalledWith(['druxt-entity', { baseUrl }])
    expect(addModule).toHaveBeenCalledWith(['druxt-schema', { baseUrl }])
  })

  test("win over the root `druxt` block's views options", async () => {
    const { addModule, options } = await install(
      { route: false },
      { druxt: { baseUrl, views: { query: { fields: [] }, route: true } } },
    )

    const { views } = addModule.mock.calls[0][0][1]
    expect(views).toStrictEqual({ query: { fields: [] }, route: false })
    // With the route setting off, the router keeps its own query strings.
    expect(options.router.stringifyQuery).toBeUndefined()
  })
})
