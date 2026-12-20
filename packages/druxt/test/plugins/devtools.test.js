import Vue from 'vue'
import { setupDevtoolsPlugin } from '@vue/devtools-api'

// The plugin adds a global mixin as it is imported, so Vue is mocked and
// the mixin is read from the call.
jest.mock('vue', () => ({ mixin: jest.fn() }))
jest.mock('@vue/devtools-api', () => ({ setupDevtoolsPlugin: jest.fn() }))

require('../../src/plugins/devtools')

describe('Vue DevTools plugin', () => {
  const env = process.env.NODE_ENV
  const [{ beforeCreate }] = Vue.mixin.mock.calls[0]

  // Runs the mixin as DevTools would, and gives back what it registered.
  const setup = () => {
    const instance = {}
    beforeCreate.call(instance)
    const [descriptor, callback] = setupDevtoolsPlugin.mock.calls[0]
    const hooks = {}
    const api = {
      addInspector: jest.fn(),
      on: new Proxy(
        {},
        {
          get: (target, name) => (handler) => {
            hooks[name] = handler
          },
        },
      ),
    }
    callback(api)
    return { api, descriptor, hooks, instance }
  }

  const componentPayload = ({ components = {}, druxt, propsData } = {}) => ({
    app: { $axios: jest.fn() },
    componentInstance: {
      $nuxt: { $options: { components } },
      $options: { _componentTag: 'DruxtEntity', druxt },
      component: {
        is: 'DruxtEntityNodeArticle',
        options: ['DruxtEntityNodeArticleDefault', 'DruxtEntityNodeArticle'],
        propsData,
        slots: ['default'],
      },
    },
    instanceData: { state: [] },
  })

  beforeEach(() => {
    process.env.NODE_ENV = 'development'
    setupDevtoolsPlugin.mockClear()
  })

  afterAll(() => {
    process.env.NODE_ENV = env
  })

  test('does nothing outside of development', () => {
    process.env.NODE_ENV = 'production'
    beforeCreate.call({})
    expect(setupDevtoolsPlugin).not.toHaveBeenCalled()
  })

  test('registers the Druxt inspector', () => {
    const { api, descriptor, instance } = setup()
    expect(descriptor).toMatchObject({
      app: instance,
      componentStateTypes: ['druxt'],
      id: 'druxt',
    })
    expect(api.addInspector).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'druxt' }),
    )
  })

  test('lists the component options of a Druxt component', () => {
    const { hooks } = setup()
    const payload = componentPayload({
      components: { DruxtEntityNodeArticle: {} },
    })
    hooks.inspectComponent(payload)

    const [state] = payload.instanceData.state
    expect(state).toMatchObject({ key: '$theme', type: 'druxt' })
    expect(state.value._custom.display).toBe('DruxtEntityNodeArticle')

    // An option with no component yet can be created, and one that has a
    // component can't.
    const [missing, existing] = state.value._custom.value
    expect(missing._custom.display).toBe('DruxtEntityNodeArticleDefault')
    expect(missing._custom.actions).toHaveLength(1)
    expect(existing._custom.actions).toStrictEqual([])
  })

  test('leaves a component that is not a Druxt component alone', () => {
    const { hooks } = setup()

    const noState = componentPayload()
    noState.instanceData.state = undefined
    hooks.inspectComponent(noState)
    expect(noState.instanceData.state).toBe(undefined)

    const noComponent = componentPayload()
    noComponent.componentInstance.component = undefined
    hooks.inspectComponent(noComponent)
    expect(noComponent.instanceData.state).toStrictEqual([])
  })

  test('asks the template middleware for a missing component', () => {
    const { hooks } = setup()
    const payload = componentPayload({
      druxt: { template: { mixins: { DruxtEntityMixin: 'druxt-entity' } } },
      propsData: { langcode: 'en', value: {} },
    })
    hooks.inspectComponent(payload)

    const [action] =
      payload.instanceData.state[0].value._custom.value[0]._custom.actions
    expect(action.tooltip).toContain('DruxtEntityNodeArticleDefault')
    action.action()

    expect(payload.app.$axios).toHaveBeenCalledWith({
      baseURL: '/',
      data: {
        path: 'DruxtEntityNodeArticleDefault',
        settings: {
          component: 'DruxtEntity',
          mixins: { DruxtEntityMixin: 'druxt-entity' },
          props: [
            { key: 'langcode', type: 'string' },
            { key: 'value', type: 'object' },
          ],
          slots: ['default'],
        },
      },
      method: 'post',
      url: '/_druxt/template/add',
    })
  })

  test('asks with no props for a component that has none', () => {
    const { hooks } = setup()
    const payload = componentPayload()
    hooks.inspectComponent(payload)
    payload.instanceData.state[0].value._custom.value[0]._custom.actions[0].action()

    expect(
      payload.app.$axios.mock.calls[0][0].data.settings.props,
    ).toStrictEqual([])
  })

  test('shows the connection details in its own inspector', () => {
    const { hooks } = setup()

    const tree = { inspectorId: 'druxt' }
    hooks.getInspectorTree(tree)
    expect(tree.rootNodes).toStrictEqual([
      { id: 'connect', label: 'Connection details' },
    ])

    const state = {
      app: {
        $druxt: {
          settings: {
            baseUrl: 'https://demo-api.druxtjs.org',
            endpoint: '/jsonapi',
          },
        },
      },
      inspectorId: 'druxt',
      nodeId: 'connect',
    }
    hooks.getInspectorState(state)
    expect(state.state.settings).toStrictEqual([
      { key: 'baseUrl', value: 'https://demo-api.druxtjs.org' },
      { key: 'endpoint', value: '/jsonapi' },
    ])
    expect(state.state.computed).toStrictEqual([
      { key: 'jsonApi', value: 'https://demo-api.druxtjs.org/jsonapi' },
    ])
  })

  test('leaves another inspector, and another node, alone', () => {
    const { hooks } = setup()

    const tree = { inspectorId: 'pinia' }
    hooks.getInspectorTree(tree)
    expect(tree.rootNodes).toBe(undefined)

    const other = { inspectorId: 'pinia', nodeId: 'connect' }
    hooks.getInspectorState(other)
    expect(other.state).toBe(undefined)

    const node = { inspectorId: 'druxt', nodeId: 'other' }
    hooks.getInspectorState(node)
    expect(node.state).toBe(undefined)
  })

  test('tags the Druxt components in the component tree', () => {
    const { hooks } = setup()

    const druxt = {
      componentInstance: { $options: { druxt: {} } },
      treeNode: { tags: [] },
    }
    hooks.visitComponentTree(druxt)
    expect(druxt.treeNode.tags).toStrictEqual([
      expect.objectContaining({ label: 'druxt' }),
    ])

    const other = {
      componentInstance: { $options: {} },
      treeNode: { tags: [] },
    }
    hooks.visitComponentTree(other)
    expect(other.treeNode.tags).toStrictEqual([])
  })
})
