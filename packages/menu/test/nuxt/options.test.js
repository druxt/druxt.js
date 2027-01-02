import { DruxtMenuNuxtModule } from '../../src/nuxtModule'

jest.mock('../../src/nuxtStorybook')

// Installs the module with options given inline, as
// `modules: [['druxt-menu', options]]` does.
const install = async (moduleOptions, options = {}) => {
  const nuxt = {
    addModule: jest.fn(),
    addPlugin: jest.fn(),
    nuxt: { hook: jest.fn() },
    options,
  }
  await DruxtMenuNuxtModule.call(nuxt, moduleOptions)
  return nuxt
}

const baseUrl = 'https://api.umami.demo.druxtjs.org'

describe('options given inline', () => {
  test('reach the druxt module and the plugin', async () => {
    const query = { requiredOnly: true }
    const { addModule, addPlugin } = await install({
      baseUrl,
      jsonApiMenuItems: false,
      query,
    })

    const [name, options] = addModule.mock.calls[0][0]
    expect(name).toBe('druxt')
    expect(options.baseUrl).toBe(baseUrl)
    expect(options.menu).toMatchObject({ jsonApiMenuItems: false, query })

    const plugin = addPlugin.mock.calls
      .map(([call]) => call)
      .find(({ fileName }) => fileName === 'druxt-menu.js')
    expect(plugin.options.baseUrl).toBe(baseUrl)
    expect(plugin.options.menu).toMatchObject({
      jsonApiMenuItems: false,
      query,
    })
  })

  test("win over the root `druxt` block's menu options", async () => {
    const { addModule } = await install(
      { jsonApiMenuItems: true },
      {
        druxt: {
          baseUrl,
          menu: { jsonApiMenuItems: false, query: { fields: [] } },
        },
      },
    )
    expect(addModule.mock.calls[0][0][1].menu).toStrictEqual({
      jsonApiMenuItems: true,
      query: { fields: [] },
    })
  })

  test("leave the root `druxt` block's base URL in place", async () => {
    const { addModule } = await install(
      { baseUrl: 'https://inline.example.com' },
      { druxt: { baseUrl } },
    )
    expect(addModule.mock.calls[0][0][1].baseUrl).toBe(baseUrl)
  })
})
