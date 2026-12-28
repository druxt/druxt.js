import 'regenerator-runtime/runtime'
import { setupDevtoolsPlugin } from '@vue/devtools-api'
import Vue from 'vue'

import { mountPage } from '../helpers/mountView'

jest.mock('@vue/devtools-api', () => ({ setupDevtoolsPlugin: jest.fn() }))

// The druxt package's Vue DevTools plugin adds a global mixin as it is
// imported. It is read from the call here, and not added.
const mixin = jest.spyOn(Vue, 'mixin').mockImplementation(() => {})
require('../../../druxt/src/plugins/devtools')
const [[{ beforeCreate }]] = mixin.mock.calls
mixin.mockRestore()

// Opens a component in Vue DevTools, and gives back the theme components it
// lists and the site's Axios instance.
const inspect = ({ $options, component }) => {
  const env = process.env.NODE_ENV
  process.env.NODE_ENV = 'development'
  try {
    beforeCreate.call({})
  } finally {
    process.env.NODE_ENV = env
  }
  const [, callback] = setupDevtoolsPlugin.mock.calls[0]
  const inspectComponent = jest.fn()
  callback({
    addInspector: () => {},
    on: {
      getInspectorState: () => {},
      getInspectorTree: () => {},
      inspectComponent,
      visitComponentTree: () => {},
    },
  })
  const payload = {
    app: { $axios: jest.fn() },
    componentInstance: {
      $nuxt: { $options: { components: {} } },
      $options,
      component,
    },
    instanceData: { state: [] },
  }
  inspectComponent.mock.calls[0][0](payload)
  return {
    $axios: payload.app.$axios,
    options: payload.instanceData.state[0].value._custom.value,
  }
}

test('Vue DevTools offers a starter wrapper for a view', async () => {
  const { views } = await mountPage()
  const { $axios, options } = inspect(views[0].vm)

  const option = options.find(
    ({ _custom }) => _custom.display === 'DruxtViewRecipesPage1',
  )
  option._custom.actions[0].action()

  // What the template middleware writes the wrapper from.
  const [{ baseURL, data, method, url }] = $axios.mock.calls[0]
  expect(baseURL).toBe('/')
  expect(method).toBe('post')
  expect(url).toBe('/_druxt/template/add')
  expect(data.path).toBe('DruxtViewRecipesPage1')
  expect(data.settings).toMatchObject({
    component: 'DruxtView',
    debug: '{ view, results }',
    mixins: { DruxtViewsViewMixin: 'druxt-views' },
  })
  expect(data.settings.slots).toStrictEqual(
    expect.arrayContaining(['header', 'filters', 'results', 'pager']),
  )
})
