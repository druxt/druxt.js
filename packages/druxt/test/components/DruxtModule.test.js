import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'

import DruxtModule from '../../src/components/DruxtModule.vue'

// Setup local vue instance.
const localVue = createLocalVue()

let mocks

describe('DruxtModule component', () => {
  beforeEach(() => {
    mocks = {
      $createElement: jest.fn(),
      $fetchState: { pending: false },
      $options: { druxt: {} },
      $nuxt: {
        context: {
          isDev: false,
        },
      },
      $route: { meta: {} },
    }
  })

  test('defaults', async () => {
    mocks.$fetchState.pending = true
    const wrapper = mount(DruxtModule, { localVue, mocks })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Data.
    expect(wrapper.vm.component).toStrictEqual({
      $attrs: {},
      is: 'DruxtWrapper',
      options: [],
      props: {},
      propsData: {},
      settings: {},
      slots: [],
    })

    // Methods.
    const wrapperData = await wrapper.vm.getWrapperData(wrapper.vm.component.is)
    expect(wrapperData).toStrictEqual({ druxt: {}, props: {} })

    expect(wrapper.vm.getModuleComponents()).toStrictEqual([])
    expect(wrapper.vm.getModulePropsData(wrapperData.props)).toStrictEqual({})

    const scopedSlots = wrapper.vm.getScopedSlots()
    expect(Object.keys(scopedSlots)).toStrictEqual([])

    const mock = {
      _init: jest.fn(),
      $options: {
        components: { test: jest.fn(() => ({ druxt: {}, props: {} })) },
      },
    }
    expect(
      await DruxtModule.methods.getWrapperData.call(mock, 'test'),
    ).toStrictEqual({ druxt: {}, props: {} })

    // HTML snapshot.
    expect(wrapper.html()).toMatchSnapshot()
  })

  test('defaults - v-model', async () => {
    const Component = {
      template: "<DruxtModule v-model='model' ref='module' />",
      components: { DruxtModule },
      data: () => ({ model: null }),
    }
    const wrapper = mount(Component, { localVue, mocks, stubs: ['DruxtDebug'] })

    // Default state.
    expect(wrapper.vm.model).toStrictEqual(null)
    expect(wrapper.vm.$refs.module.component.props.value).toStrictEqual(
      undefined,
    )
    expect(wrapper.vm.$refs.module.model).toStrictEqual(null)
    expect(wrapper.vm.$refs.module.value).toStrictEqual(null)

    // Change model value.
    await wrapper.setData({ model: { test: true } })

    expect(wrapper.vm.model).toStrictEqual({ test: true })
    expect(wrapper.vm.$refs.module.component.props.value).toStrictEqual({
      test: true,
    })
    expect(wrapper.vm.$refs.module.model).toStrictEqual({ test: true })
    expect(wrapper.vm.$refs.module.value).toStrictEqual({ test: true })
  })

  test('v-model - emits once per inner input and never echoes the parent', async () => {
    const Component = {
      template: "<DruxtModule v-model='model' ref='module' />",
      components: { DruxtModule },
      data: () => ({ model: null }),
    }
    const wrapper = mount(Component, { localVue, mocks, stubs: ['DruxtDebug'] })
    const module = wrapper.findComponent(DruxtModule)

    // A value the parent set is not emitted back to it.
    await wrapper.setData({ model: { test: true } })
    await localVue.nextTick()
    expect(module.emitted().input).toBeUndefined()

    // An input from the wrapper reaches the parent once, not again from the
    // model watcher.
    wrapper.vm.$refs.module.$refs.component.$emit('input', { test: false })
    await localVue.nextTick()
    await localVue.nextTick()
    expect(wrapper.vm.model).toStrictEqual({ test: false })
    expect(module.emitted().input).toHaveLength(1)

    // A value the module sets itself, as after a fetch, still reaches the parent.
    wrapper.vm.$refs.module.model = { fetched: true }
    await localVue.nextTick()
    expect(wrapper.vm.model).toStrictEqual({ fetched: true })
    expect(module.emitted().input).toHaveLength(2)
  })

  test('v-model - a parent that normalizes the value hears the input once', async () => {
    const Component = {
      template:
        "<DruxtModule :value='model' @input='model = $event.trim()' ref='module' />",
      components: { DruxtModule },
      data: () => ({ model: null }),
    }
    const wrapper = mount(Component, { localVue, mocks, stubs: ['DruxtDebug'] })
    const module = wrapper.findComponent(DruxtModule)

    wrapper.vm.$refs.module.$refs.component.$emit('input', ' new ')
    await localVue.nextTick()
    await localVue.nextTick()

    expect(module.emitted().input).toStrictEqual([[' new ']])
    expect(wrapper.vm.model).toBe('new')
    expect(wrapper.vm.$refs.module.model).toBe('new')
  })

  test('v-model - a value the module clears reaches the parent', async () => {
    const Component = {
      template: "<DruxtModule v-model='model' ref='module' />",
      components: { DruxtModule },
      data: () => ({ model: null }),
    }
    const wrapper = mount(Component, { localVue, mocks, stubs: ['DruxtDebug'] })
    const module = wrapper.findComponent(DruxtModule)

    // An input from the wrapper, so the module holds a value to clear.
    wrapper.vm.$refs.module.$refs.component.$emit('input', 'typed')
    await localVue.nextTick()
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('typed')
    expect(module.emitted().input).toHaveLength(1)

    // DruxtField writes a cleared field as undefined, and assigns the model
    // directly rather than going through a wrapper input. "No input recorded"
    // must not read as an input of undefined, or the parent keeps 'typed'.
    wrapper.vm.$refs.module.model = undefined
    await localVue.nextTick()

    expect(module.emitted().input).toHaveLength(2)
    expect(module.emitted().input[1]).toStrictEqual([undefined])
    expect(wrapper.vm.model).toBe(undefined)
  })

  test('value - an empty string stays an empty string', () => {
    const wrapper = mount(DruxtModule, {
      localVue,
      mocks,
      propsData: { value: '' },
      stubs: ['DruxtDebug'],
    })
    expect(wrapper.vm.value).toBe('')
  })

  test('watch - lang', async () => {
    // Setup component.
    const wrapper = mount(DruxtModule, { localVue, mocks })
    wrapper.vm.$fetch = jest.fn()
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Ensure defaults.
    expect(wrapper.vm.lang).toBe(undefined)

    // Update langcode.
    await wrapper.setProps({ langcode: 'en' })

    // Ensure fetch is called and computed prop is updated.
    expect(wrapper.vm.$fetch).toHaveBeenCalled()
    expect(wrapper.vm.lang).toBe('en')
  })

  test('watch - lang, while a fetch is running', async () => {
    const wrapper = mount(DruxtModule, { localVue, mocks })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Nuxt 2's $fetch: a call made while a fetch runs gets that fetch's
    // promise back, and starts nothing new.
    const started = []
    const finish = []
    wrapper.vm.$fetch = jest.fn(function () {
      if (!this._fetchPromise) {
        started.push(this.lang)
        this._fetchPromise = new Promise((resolve) =>
          finish.push(resolve),
        ).then(() => {
          delete this._fetchPromise
        })
      }
      return this._fetchPromise
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve))

    // The first switch starts a fetch, and the second arrives before it ends.
    await wrapper.setProps({ langcode: 'en' })
    await wrapper.setProps({ langcode: 'es' })
    expect(started).toStrictEqual(['en'])

    // Once the first fetch ends, the second language is fetched.
    finish[0]()
    await settle()
    expect(started).toStrictEqual(['en', 'es'])

    finish[1]()
    await settle()
    expect(wrapper.vm._fetchPromise).toBe(undefined)
  })

  test('fetch - a fetch whose language changed while it ran leaves the component alone', async () => {
    const release = []
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        fetchData: () => new Promise((resolve) => release.push(resolve)),
      },
    }
    const wrapper = mount(CustomModule, {
      localVue,
      mocks: { ...mocks, $fetch: jest.fn() },
      propsData: { langcode: 'es' },
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve))

    // The language changes while the Spanish fetch runs, so its result is dropped for the English one.
    const before = wrapper.vm.component
    const stale = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    await wrapper.setProps({ langcode: 'en' })
    release.shift()()
    await stale
    expect(wrapper.vm.component).toBe(before)

    // A fetch that ends in the language it started in is applied.
    const current = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    release.shift()()
    await current
    expect(wrapper.vm.component).not.toBe(before)
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
  })

  test('fetch - a fetch dropped while its data loads leaves the wrapper props of the component it kept', async () => {
    const release = []
    const loaded = { props: { marker: { type: String } }, druxt: {} }
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        fetchData: () => new Promise((resolve) => release.push(resolve)),
      },
      methods: { getWrapperData: async () => loaded },
    }
    const wrapper = mount(CustomModule, {
      localVue,
      mocks: { ...mocks, $fetch: jest.fn() },
      propsData: { langcode: 'es' },
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve))

    // The wrapper has loaded and the data hasn't when the language changes.
    const before = wrapper.vm.wrapperProps
    const stale = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    await wrapper.setProps({ langcode: 'en' })
    release.shift()()
    await stale
    expect(wrapper.vm.wrapperProps).toBe(before)

    // A fetch that ends in the language it started in sets them with its component.
    const current = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    release.shift()()
    await current
    expect(wrapper.vm.wrapperProps).toBe(loaded.props)
  })

  test('fetch - a config fetched after the language changed leaves the component alone', async () => {
    const release = []
    const getWrapperData = jest.fn(async () => ({ props: {}, druxt: {} }))
    // No fetchData, as with DruxtBlock, whose fetchConfig is its only request.
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        fetchConfig: () => new Promise((resolve) => release.push(resolve)),
      },
      methods: { getWrapperData },
    }
    const wrapper = mount(CustomModule, {
      localVue,
      mocks: { ...mocks, $fetch: jest.fn() },
      propsData: { langcode: 'es' },
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve))

    const before = wrapper.vm.component
    const stale = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    await wrapper.setProps({ langcode: 'en' })
    release.shift()()
    await stale
    // The fetch ends there, before the wrapper is looked up.
    expect(getWrapperData).not.toHaveBeenCalled()
    expect(wrapper.vm.component).toBe(before)

    const current = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    release.shift()()
    await current
    expect(wrapper.vm.component).not.toBe(before)
  })

  test('fetch - a wrapper that loads after the language changed leaves the component alone', async () => {
    const release = []
    // No fetchData, as with DruxtBlock, so the wrapper load is the last thing the fetch waits for.
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {},
      methods: {
        getWrapperData: () => new Promise((resolve) => release.push(resolve)),
      },
    }
    const wrapper = mount(CustomModule, {
      localVue,
      mocks: { ...mocks, $fetch: jest.fn() },
      propsData: { langcode: 'es' },
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve))
    const loaded = { props: { marker: { type: String } }, druxt: {} }

    const before = wrapper.vm.component
    const stale = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    await wrapper.setProps({ langcode: 'en' })
    release.shift()(loaded)
    await stale
    expect(wrapper.vm.component).toBe(before)
    expect(wrapper.vm.wrapperProps).not.toBe(loaded.props)

    // A wrapper that loads in the language the fetch started in is applied.
    const current = wrapper.vm.$options.fetch.call(wrapper.vm)
    await settle()
    release.shift()(loaded)
    await current
    expect(wrapper.vm.component).not.toBe(before)
    expect(wrapper.vm.wrapperProps).toBe(loaded.props)
  })

  test.each(['fetchConfig', 'fetchData'])(
    'fetch - a %s that fails after the language changed leaves the component alone',
    async (hook) => {
      const fail = []
      const CustomModule = {
        name: 'CustomModule',
        extends: DruxtModule,
        druxt: {
          [hook]: () => new Promise((resolve, reject) => fail.push(reject)),
        },
      }
      const wrapper = mount(CustomModule, {
        localVue,
        mocks: { ...mocks, $fetch: jest.fn() },
        propsData: { langcode: 'es' },
      })
      const settle = () => new Promise((resolve) => setTimeout(resolve))

      // The Spanish request fails once the language is English, so its error is not shown.
      const before = wrapper.vm.component
      const stale = wrapper.vm.$options.fetch.call(wrapper.vm)
      await settle()
      await wrapper.setProps({ langcode: 'en' })
      fail.shift()(new Error('Spanish'))
      await stale
      expect(wrapper.vm.component).toBe(before)

      // A request that fails in the language it started in shows its error.
      const current = wrapper.vm.$options.fetch.call(wrapper.vm)
      await settle()
      fail.shift()(new Error('English'))
      await current
      expect(wrapper.vm.component.is).toBe('DruxtDebug')
      expect(wrapper.vm.component.props.summary).toBe('English')
    },
  )

  test('error', async () => {
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
    }

    let wrapper = mount(CustomModule, {
      localVue,
      mocks,
      stubs: ['DruxtDebug'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.component.is).toBe('DruxtWrapper')

    // Simulate error.
    const err = {
      response: {
        status: '500',
        statusText: 'Test error',
        data: {
          errors: [
            {
              details: 'Test error',
            },
          ],
        },
      },
    }
    wrapper.vm.error(err)

    // Expect the component to be DruxtDebug.
    expect(wrapper.vm.component.is).toBe('DruxtDebug')
    // Expect the component props to match snapshot.
    expect(wrapper.vm.component.props).toMatchSnapshot()

    // Fetch config error.
    CustomModule.druxt = {
      fetchConfig: async () => {
        throw new Error('Fetch config error')
      },
    }
    wrapper = mount(CustomModule, { localVue, mocks, stubs: ['DruxtDebug'] })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    // Expect the component to be DruxtDebug.
    expect(wrapper.vm.component.is).toBe('DruxtDebug')
    // Expect the component props to match snapshot.
    expect(wrapper.vm.component.props).toMatchSnapshot()

    // Fetch data error.
    CustomModule.druxt = {
      fetchData: async () => {
        throw new Error('Fetch data error')
      },
    }
    wrapper = mount(CustomModule, { localVue, mocks, stubs: ['DruxtDebug'] })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    // Expect the component to be DruxtDebug.
    expect(wrapper.vm.component.is).toBe('DruxtDebug')
    // Expect the component props to match snapshot.
    expect(wrapper.vm.component.props).toMatchSnapshot()
  })

  test('error - required props', () => {
    const mock = {
      $createElement: jest.fn(),
      $options: {
        props: {
          test: {
            type: Boolean,
            required: true,
          },
        },
      },
      $nuxt: {
        context: {},
      },
      $scopedSlots: {},
    }
    DruxtModule.methods.getScopedSlots.call(mock).default()
    expect(mock.$createElement).toHaveBeenCalledWith('DruxtDebug', {
      props: { summary: 'Missing required props: test.' },
    })
  })

  test('custom module - no wrapper', async () => {
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        componentOptions: () => {},
        propsData: () => ({ foo: 'bar' }),
        slots: (h) => ({ default: () => h('div', ['test']) }),
      },
    }

    const wrapper = mount(CustomModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Data.
    expect(wrapper.vm.component).toStrictEqual({
      $attrs: { foo: 'bar', langcode: undefined },
      is: 'DruxtWrapper',
      options: [],
      props: {},
      propsData: { foo: 'bar', langcode: undefined },
      settings: {},
      slots: ['default'],
    })

    // Methods.
    const wrapperData = await wrapper.vm.getWrapperData(wrapper.vm.component.is)
    expect(wrapperData).toStrictEqual({ druxt: {}, props: {} })

    expect(wrapper.vm.getModuleComponents(wrapperData.props)).toStrictEqual([])
    expect(wrapper.vm.getModulePropsData()).toStrictEqual({
      $attrs: { foo: 'bar', langcode: undefined },
      props: {},
      propsData: { foo: 'bar', langcode: undefined },
    })
    expect(Object.keys(wrapper.vm.getScopedSlots())).toStrictEqual(['default'])

    // HTML snapshot.
    expect(wrapper.html()).toMatchSnapshot()
  })

  test('pending - first fetch renders the bare wrapper', async () => {
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        componentOptions: () => {},
        propsData: () => ({ foo: 'bar' }),
        slots: (h) => ({ default: () => h('div', ['test']) }),
      },
    }

    mocks.$fetchState.pending = true
    const wrapper = mount(CustomModule, { localVue, mocks })
    expect(wrapper.html()).toBe('<div></div>')
  })

  test('pending - refetch keeps the rendered content', async () => {
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        componentOptions: () => {},
        propsData: () => ({ foo: 'bar' }),
        slots: (h) => ({ default: () => h('div', ['test']) }),
      },
    }

    const wrapper = mount(CustomModule, { localVue, mocks })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    await localVue.nextTick()
    const resolved = wrapper.html()
    expect(resolved).toContain('test')

    // Start a refetch.
    mocks.$fetchState.pending = true
    wrapper.vm.$forceUpdate()
    await localVue.nextTick()
    expect(wrapper.html()).toBe(resolved)
  })

  test('pending - refetch does not keep an error', async () => {
    const wrapper = mount(DruxtModule, {
      localVue,
      mocks,
      stubs: ['DruxtDebug'],
    })
    wrapper.vm.error(new Error('test'), {
      component: { is: 'DruxtWrapper', options: [], settings: {} },
    })
    await localVue.nextTick()
    expect(wrapper.html()).toContain('druxtdebug')

    mocks.$fetchState.pending = true
    wrapper.vm.$forceUpdate()
    await localVue.nextTick()
    expect(wrapper.html()).toBe('<div></div>')
  })

  test('pending - an error with no component context renders the wrapper', async () => {
    const wrapper = mount(DruxtModule, {
      localVue,
      mocks,
      stubs: ['DruxtDebug'],
    })
    // A `fetchConfig` failure calls `error()` without the wrapper component data.
    wrapper.vm.error(new Error('test'))
    await localVue.nextTick()

    mocks.$fetchState.pending = true
    wrapper.vm.$forceUpdate()
    await localVue.nextTick()
    expect(wrapper.html()).toBe('<div></div>')
  })

  test('custom module - wrapper', async () => {
    localVue.component('CustomModuleWrapper', {
      druxt: { foo: 'bar' },
      props: { foo: null },
      render: () => null,
    })

    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        componentOptions: () => [['wrapper']],
        async fetchConfig() {},
        async fetchData() {},
        propsData: () => ({ foo: 'bar' }),
        settings: (context, settings) => ({ ...settings, custom: true }),
        slots: (h) => ({ default: () => h('div', ['test']) }),
      },
    }

    const wrapper = mount(CustomModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Data.
    expect(wrapper.vm.component).toStrictEqual({
      $attrs: { langcode: undefined },
      is: 'CustomModuleWrapper',
      options: ['CustomModuleWrapper'],
      props: { foo: 'bar' },
      propsData: { foo: 'bar', langcode: undefined },
      settings: { foo: 'bar', custom: true },
      slots: ['default'],
    })

    // Methods.
    const wrapperData = await wrapper.vm.getWrapperData(wrapper.vm.component.is)
    expect(wrapperData.druxt).toStrictEqual({ foo: 'bar' })
    expect(Object.keys(wrapperData.props)).toStrictEqual(['foo'])

    expect(wrapper.vm.getModuleComponents()).toStrictEqual([
      {
        global: true,
        name: 'CustomModuleWrapper',
        parts: ['Wrapper'],
      },
    ])
    expect(wrapper.vm.getModulePropsData(wrapperData.props)).toStrictEqual({
      $attrs: { langcode: undefined },
      props: { foo: 'bar' },
      propsData: { foo: 'bar', langcode: undefined },
    })
    expect(Object.keys(wrapper.vm.getScopedSlots())).toStrictEqual(['default'])

    // v-model
    expect(wrapper.vm.model).toBe(null)
    await wrapper.setData({ model: { test: 'true' } })
    expect(wrapper.vm.model).toStrictEqual({ test: 'true' })

    wrapper.vm.$refs.component.$emit('input', { test: false })
    expect(wrapper.vm.model).toStrictEqual({ test: false })

    // HTML snapshot.
    expect(wrapper.html()).toMatchSnapshot()
  })

  test('component options', async () => {
    const CustomModule = {
      name: 'CustomModule',
      extends: DruxtModule,
      druxt: {
        componentOptions: () => [
          ['foo', 'bar'],
          ['foo', 'bar', 'baz'],
        ],
        async fetchConfig() {},
        async fetchData() {},
        propsData: () => ({ foo: 'bar' }),
        settings: (context, settings) => ({ ...settings, custom: true }),
        slots: (h) => ({ default: () => h('div', ['test']) }),
      },
    }

    const wrapper = mount(CustomModule, {
      localVue,
      mocks,
      // propsData: { langcode: 'en' },
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.component.options).toStrictEqual([
      'CustomModuleFooBarBaz',
      'CustomModuleFooBar',
      'CustomModuleFoo',
    ])

    wrapper.vm.$fetch = wrapper.vm.$options.fetch
    await wrapper.setProps({ langcode: 'en' })
    await localVue.nextTick()
    expect(wrapper.vm.component.options).toStrictEqual([
      'CustomModuleFooBarBazEn',
      'CustomModuleFooBarEn',
      'CustomModuleFooBarBaz',
      'CustomModuleFooEn',
      'CustomModuleFooBar',
      'CustomModuleFoo',
    ])
  })

  test('dev mode slot', async () => {
    mocks.$nuxt.context.isDev = true
    const wrapper = mount(DruxtModule, {
      localVue,
      mocks,
      stubs: ['DruxtDebug'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Default slot.
    await wrapper.setData({
      component: {
        ...wrapper.vm.component,
        options: ['Test'],
      },
    })
    const slot = wrapper.vm.getScopedSlots().default.call(wrapper.vm)
    expect(slot.tag.endsWith('DruxtDebug')).toBe(true)
  })

  test('custom default slot', async () => {
    const customModule = {
      extends: DruxtModule,
      druxt: {},
    }

    const scopedSlots = { default: jest.fn() }
    const wrapper = mount(customModule, { localVue, mocks, scopedSlots })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    wrapper.vm.getScopedSlots().default.call(wrapper.vm)
    expect(scopedSlots.default).toHaveBeenCalled()

    await wrapper.setProps({ wrapper: true })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
  })

  test('propsData follows a prop change without a refetch', async () => {
    // Nuxt 2 doesn't re-run fetch() when a component's own props change, so a
    // reused instance kept whatever propsData its first fetch() built. A
    // DruxtField re-rendered with a form schema kept rendering the view one.
    const SchemaModule = {
      name: 'SchemaModule',
      extends: DruxtModule,
      props: { schema: { type: Object, default: () => ({ id: 'view' }) } },
      druxt: {
        componentOptions: () => {},
        propsData: ({ schema }) => ({ schema }),
      },
    }

    const wrapper = mount(SchemaModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(wrapper.vm.component.propsData.schema).toStrictEqual({ id: 'view' })

    await wrapper.setProps({ schema: { id: 'form' } })
    expect(wrapper.vm.component.propsData.schema).toStrictEqual({ id: 'form' })
    expect(wrapper.vm.$fetchState.pending).toBe(false)
  })

  test('propsData JSON cannot compare rebuilds rather than assuming it matched', async () => {
    // A function writes as undefined, a Map as {}, NaN as null. Comparing the
    // text would call two different values the same and skip the rebuild.
    const CallbackModule = {
      name: 'CallbackModule',
      extends: DruxtModule,
      props: { step: { type: Number, default: 1 } },
      druxt: {
        componentOptions: () => {},
        // Every difference here is invisible to JSON: a function writes as
        // undefined and a Set as {}, so the text is identical either way.
        propsData: ({ step }) => ({
          onSelect: () => step,
          meta: { tags: new Set([step]) },
          label: 'same',
        }),
      },
    }

    const wrapper = mount(CallbackModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    const first = wrapper.vm.component.propsData

    await wrapper.setProps({ step: 2 })
    expect(wrapper.vm.component.propsData).not.toBe(first)
    expect(wrapper.vm.component.propsData.onSelect()).toBe(2)
    expect([...wrapper.vm.component.propsData.meta.tags]).toStrictEqual([2])
  })

  test('a rebuild is still skipped when the values are known to match', async () => {
    const PlainModule = {
      name: 'PlainModule',
      extends: DruxtModule,
      props: { step: { type: Number, default: 1 } },
      druxt: {
        componentOptions: () => {},
        // Reads step, so the watcher runs, but never reports a different value.
        propsData: ({ step }) => ({
          label: step > 0 ? 'positive' : 'negative',
        }),
      },
    }

    const wrapper = mount(PlainModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    const first = wrapper.vm.component.propsData

    await wrapper.setProps({ step: 2 })
    expect(wrapper.vm.component.propsData).toBe(first)
  })

  test('an undefined property compares, so an echoed value does not rebuild', async () => {
    // DruxtEntity's propsData carries `included: undefined` for a resource
    // fetched without includes. When undefined counted as "cannot compare",
    // every echo of a wrapper's own input rebuilt it, and a wrapper that emits
    // from an entity watcher looped until the tab crashed.
    const EntityModule = {
      name: 'EntityModule',
      extends: DruxtModule,
      props: { step: { type: Number, default: 1 } },
      druxt: {
        componentOptions: () => {},
        propsData: ({ step }) => ({
          entity: { title: 'same', included: undefined, step: step > 0 },
        }),
      },
    }

    const wrapper = mount(EntityModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    const first = wrapper.vm.component.propsData

    await wrapper.setProps({ step: 2 })
    expect(wrapper.vm.component.propsData).toBe(first)
  })

  test('an undefined array item still rebuilds, because JSON writes it as null', async () => {
    const ListModule = {
      name: 'ListModule',
      extends: DruxtModule,
      props: { step: { type: Number, default: 1 } },
      druxt: {
        componentOptions: () => {},
        propsData: ({ step }) => ({ items: [step === 1 ? null : undefined] }),
      },
    }

    const wrapper = mount(ListModule, {
      localVue,
      mocks,
      stubs: ['DruxtWrapper'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    const first = wrapper.vm.component.propsData

    await wrapper.setProps({ step: 2 })
    expect(wrapper.vm.component.propsData).not.toBe(first)
    expect(wrapper.vm.component.propsData.items).toStrictEqual([undefined])
  })

  test('a rebuild splits new propsData across the wrapper props and attributes', async () => {
    localVue.component('SchemaModuleWrapper', {
      druxt: {},
      props: { schema: { type: Object, default: null } },
      render: () => null,
    })

    const SchemaModule = {
      name: 'SchemaModule',
      extends: DruxtModule,
      props: { schema: { type: Object, default: () => ({ id: 'view' }) } },
      druxt: {
        componentOptions: () => [['wrapper']],
        propsData: ({ schema }) => ({ schema, label: schema.id }),
      },
    }

    const wrapper = mount(SchemaModule, { localVue, mocks })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(wrapper.vm.component.is).toBe('SchemaModuleWrapper')

    await wrapper.setProps({ schema: { id: 'form' } })
    // A prop the wrapper registers stays a prop; the rest stay attributes.
    expect(wrapper.vm.component.props.schema).toStrictEqual({ id: 'form' })
    expect(wrapper.vm.component.$attrs.label).toBe('form')
    expect(wrapper.vm.component.$attrs.schema).toBe(undefined)
  })

  test('an errored module keeps its debug props when a prop changes', async () => {
    const BrokenModule = {
      name: 'BrokenModule',
      extends: DruxtModule,
      props: { schema: { type: Object, default: () => ({ id: 'view' }) } },
      druxt: {
        componentOptions: () => {},
        fetchData: () => {
          throw new Error('Backend down')
        },
        propsData: ({ schema }) => ({ schema }),
      },
    }

    const wrapper = mount(BrokenModule, {
      localVue,
      mocks,
      stubs: ['DruxtDebug'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(wrapper.vm.component.is).toBe('DruxtDebug')
    const errorProps = wrapper.vm.component.props

    await wrapper.setProps({ schema: { id: 'form' } })
    expect(wrapper.vm.component.is).toBe('DruxtDebug')
    expect(wrapper.vm.component.props).toStrictEqual(errorProps)
  })
})
