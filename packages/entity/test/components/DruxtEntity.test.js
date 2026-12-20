import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import Vuex from 'vuex'
import mockAxios from 'jest-mock-axios'
import { getMockResource } from '../../../test-utils/src'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import { DruxtSchemaStore } from '../../../schema/src'
import DruxtEntity from '../../src/components/DruxtEntity.vue'
import DruxtField from '../../src/components/DruxtField.vue'
import DruxtDevelTemplate from '../../../druxt/src/components/DruxtDevelTemplate.vue'

let localVue

const stubs = ['DruxtDebug', 'DruxtEntityNodePage']
let store

const mocks = {
  $druxt: {
    settings: {},
  },
  $fetchState: {
    pending: false,
  },
  $nuxt: {
    context: {
      isDev: false,
    },
  },
  $route: { meta: {} },
}

const mountComponent = (propsData) => {
  return mount(DruxtEntity, {
    components: { DruxtDevelTemplate },
    localVue,
    mocks,
    propsData,
    store,
    stubs,
  })
}

describe('DruxtEntity', () => {
  beforeEach(() => {
    localVue = createLocalVue()
    localVue.use(Vuex)
    localVue.component('DruxtField', DruxtField)

    mockAxios.reset()

    // Setup vuex store.
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')

    DruxtSchemaStore({ store })
    store.$druxtSchema = {
      import: (schema) => {
        return require(`../../../../test/__fixtures__/schemas/${schema}.json`)
      },
    }

    store.app = { context: { error: jest.fn() }, store }
  })

  test('component defaults', async () => {
    const mockPage = await getMockResource('node--page')

    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtEntity.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe(`DruxtEntity:node--page:${mockPage.data.id}:default:0`)

    expect(mockAxios.get).toHaveBeenCalledTimes(2)

    // Props.
    expect(wrapper.vm.mode).toBe('default')
    expect(wrapper.vm.type).toBe('node--page')
    expect(wrapper.vm.uuid).toBe(mockPage.data.id)

    // Data.
    expect(Object.keys(wrapper.vm.component.$attrs)).toStrictEqual([
      'langcode',
      'entity',
      'fields',
      'schema',
      'value',
    ])
    expect(wrapper.vm.component.is).toBe('DruxtEntityNodePage')
    expect(wrapper.vm.component.options).toMatchSnapshot()
    expect(wrapper.vm.component.props).toStrictEqual({})
    expect(Object.keys(wrapper.vm.component.propsData)).toStrictEqual([
      'langcode',
      'entity',
      'fields',
      'schema',
      'value',
    ])

    expect(Object.keys(wrapper.vm.entity)).toStrictEqual([
      'type',
      'id',
      'links',
      'attributes',
      'relationships',
    ])
    expect(Object.keys(wrapper.vm.fields)).toStrictEqual(['field_body'])
    expect(Object.keys(wrapper.vm.schema)).toStrictEqual([
      'id',
      'resourceType',
      'fields',
      'groups',
      'config',
    ])

    expect(wrapper.html()).toMatchSnapshot()
  })

  test('an attribute crosses the module chain without the data leaking into the markup', async () => {
    // A site sets an attribute on DruxtEntity. It has to reach the field
    // components below, while the entity, fields and schema objects the
    // modules pass each other stay out of the markup.
    const mockPage = await getMockResource('node--page')
    localVue.component('DruxtFieldTextDefault', {
      render: (h) => h('div', 'field'),
    })

    const wrapper = mount(DruxtEntity, {
      localVue,
      mocks,
      propsData: { uuid: mockPage.data.id, type: 'node--page' },
      attrs: { 'data-source': 'site', id: 'entity-root' },
      store,
      stubs: ['DruxtDebug'],
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    await wrapper.vm.$nextTick()

    const html = wrapper.html()

    // Nothing the modules hand each other is markup.
    expect(html).not.toContain('[object Object]')
    for (const key of ['entity=', 'fields=', 'schema=', 'value=']) {
      expect(html).not.toContain(key)
    }

    // The site's attribute is on the entity's root, and reached the field below.
    expect(wrapper.element.getAttribute('data-source')).toBe('site')
    const field = wrapper.findComponent({ name: 'DruxtField' })
    expect(field.exists()).toBe(true)
    expect(field.vm.$attrs['data-source']).toBe('site')

    // id names one element, so it stays on the entity and is not repeated below.
    expect(html.match(/id="entity-root"/g)).toHaveLength(1)

    // Everything else still carries down the chain, which is what #632 added it for.
    expect(html.match(/data-source="site"/g).length).toBeGreaterThan(1)
  })

  test('wrapper component - filtered', async () => {
    const mockPage = await getMockResource('node--page')

    localVue.component('DruxtEntityNodePageDefault', {
      props: ['entity', 'fields', 'schema', 'value'],
      druxt: {
        query: {
          fields: ['title'],
          schema: true,
        },
      },
      render(h) {
        return h('div', [JSON.stringify(this.entity)])
      },
    })

    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Data.
    expect(wrapper.vm.component.$attrs).toStrictEqual({ langcode: undefined })
    expect(wrapper.vm.component.is).toBe('DruxtEntityNodePageDefault')
    expect(Object.keys(wrapper.vm.component.props)).toStrictEqual([
      'value',
      'schema',
      'fields',
      'entity',
    ])

    expect(Object.keys(wrapper.vm.entity)).toStrictEqual([
      'type',
      'id',
      'links',
      'attributes',
    ])

    // Methods.
    const viewSchema = require('../../../../test/__fixtures__/schemas/node--page--default--view.json')
    expect(
      wrapper.vm.getQuery(wrapper.vm.component.settings).data.fields[
        'node--page'
      ],
    ).toBe([...viewSchema.fields.map((field) => field.id), 'title'].join(','))
  })

  test('wrapper component - includes', async () => {
    const mockPage = await getMockResource('node--page')

    localVue.component('DruxtEntityNodePageDefault', {
      props: ['entity', 'fields', 'schema', 'value'],
      druxt: {
        query: {
          fields: [['title'], ['user--user', ['display_name']]],
          include: ['uid'],
          schema: true,
        },
      },
      render(h) {
        return h('div', [JSON.stringify(this.entity)])
      },
    })

    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Data.
    expect(wrapper.vm.component.$attrs).toStrictEqual({ langcode: undefined })
    expect(wrapper.vm.component.is).toBe('DruxtEntityNodePageDefault')
    expect(Object.keys(wrapper.vm.component.props)).toStrictEqual([
      'value',
      'schema',
      'fields',
      'entity',
    ])

    expect(Object.keys(wrapper.vm.entity)).toStrictEqual([
      'type',
      'id',
      'links',
      'attributes',
      'relationships',
      'included',
    ])
    expect(Object.keys(wrapper.vm.entity.included[0])).toStrictEqual([
      'type',
      'id',
      'links',
      'attributes',
    ])

    // Methods.
    const viewSchema = require('../../../../test/__fixtures__/schemas/node--page--default--view.json')
    expect(
      wrapper.vm.getQuery(wrapper.vm.component.settings).data.fields[
        'node--page'
      ],
    ).toBe([...viewSchema.fields.map((field) => field.id), 'title'].join(','))
  })

  test('component - query settings', async () => {
    const mockPage = await getMockResource('node--page')

    const settings = {
      query: {
        fields: [['user--user', ['display_name']]],
        include: ['uid'],
      },
    }
    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
      settings,
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(Object.keys(wrapper.vm.entity.included[0].attributes)).toStrictEqual(
      ['display_name'],
    )
  })

  test('v-model - entity', async () => {
    const model = {
      attributes: {},
      included: undefined,
      relationships: {},
      type: 'node--page',
    }
    const Component = {
      template:
        "<DruxtEntity v-model='model' :type='model.type' ref='component' />",
      components: { DruxtEntity },
      data: () => ({ model }),
    }
    const wrapper = mount(Component, { localVue, mocks, store })
    expect(wrapper.vm.$refs.component.entity).toStrictEqual(model)
    expect(wrapper.vm.$refs.component.type).toStrictEqual(model.type)
    expect(wrapper.vm.$refs.component.value).toStrictEqual(model)

    expect(mockAxios.get).toHaveBeenCalledTimes(0)

    const mockData = {
      ...model,
      attributes: {
        field_body: {
          value: 'Test',
        },
      },
    }

    wrapper.vm.$refs.component.$emit('input', mockData)
    expect(wrapper.vm.model).toStrictEqual(mockData)
  })

  describe('v-model - a fetch that is still pending', () => {
    // Mounts a v-model parent with no value, starts the entity's fetch and
    // holds its request until `respond` is called.
    const startFetch = () => {
      const Component = {
        template:
          "<DruxtEntity v-model='model' type='node--page' uuid='abc' ref='entity' />",
        components: { DruxtEntity },
        data: () => ({ model: undefined }),
      }
      const wrapper = mount(Component, { localVue, mocks, store, stubs })
      const entity = wrapper.vm.$refs.entity
      let respond
      entity.getResource = () =>
        new Promise((resolve) => {
          respond = resolve
        })
      const fetching = entity.$options.druxt.fetchData.call(entity, {
        query: {},
      })
      const fetched = {
        data: {
          type: 'node--page',
          id: 'abc',
          attributes: { title: 'Fetched' },
          relationships: {},
        },
      }
      return { entity, fetching, respond: () => respond(fetched), wrapper }
    }

    test('leaves a value the parent set meanwhile in place', async () => {
      const { entity, fetching, respond, wrapper } = startFetch()

      const draft = {
        type: 'node--page',
        attributes: { title: 'Draft' },
        relationships: {},
      }
      await wrapper.setData({ model: draft })
      respond()
      await fetching
      await localVue.nextTick()

      expect(entity.model.attributes.title).toBe('Draft')
      expect(wrapper.vm.model).toBe(draft)
    })

    test('applies the response when the parent set nothing', async () => {
      const { entity, fetching, respond } = startFetch()

      respond()
      await fetching

      expect(entity.model.attributes.title).toBe('Fetched')
    })
  })

  test('a fetch whose language changed while it ran leaves the model alone', async () => {
    const wrapper = mount(DruxtEntity, {
      localVue,
      mocks: { ...mocks, $fetch: jest.fn() },
      propsData: { type: 'node--page', uuid: 'abc', langcode: 'es' },
      store,
      stubs,
    })
    let respond
    wrapper.vm.getResource = () =>
      new Promise((resolve) => {
        respond = resolve
      })
    const before = wrapper.vm.model

    const fetching = wrapper.vm.$options.druxt.fetchData.call(wrapper.vm, {
      query: {},
    })
    await wrapper.setProps({ langcode: 'en' })
    respond({
      data: {
        type: 'node--page',
        id: 'abc',
        attributes: { title: 'Spanish title' },
        relationships: {},
      },
    })
    await fetching

    expect(wrapper.vm.model).toBe(before)
  })

  test('v-model - fields', async () => {
    const mockPage = await getMockResource('node--page')

    const propsData = { uuid: mockPage.data.id, type: 'node--page' }
    const wrapper = mount(DruxtEntity, { localVue, mocks, propsData, store })

    await wrapper.vm.$options.fetch.call(wrapper.vm)

    wrapper.vm.$refs.field_body.$emit('input', 'test')
    expect(wrapper.vm.model.attributes.field_body).toBe('test')
  })

  test('watch - props $fetch', async () => {
    const $fetch = jest.fn()
    expect($fetch).toHaveBeenCalledTimes(0)
    DruxtEntity.watch.mode.call({ $fetch })
    expect($fetch).toHaveBeenCalledTimes(1)
    DruxtEntity.watch.schemaType.call({ $fetch })
    expect($fetch).toHaveBeenCalledTimes(2)
    DruxtEntity.watch.type.call({ $fetch })
    expect($fetch).toHaveBeenCalledTimes(3)
    DruxtEntity.watch.uuid.call({
      $fetch,
      fetchAgain: DruxtEntity.methods.fetchAgain,
    })
    expect($fetch).toHaveBeenCalledTimes(4)
  })

  test('watch - uuid waits for a running fetch', async () => {
    const $fetch = jest.fn()
    let settle
    const _fetchPromise = new Promise((resolve) => {
      settle = resolve
    })
    DruxtEntity.watch.uuid.call({
      $fetch,
      _fetchPromise,
      fetchAgain: DruxtEntity.methods.fetchAgain,
    })
    await Promise.resolve()
    expect($fetch).not.toHaveBeenCalled()
    settle()
    await _fetchPromise
    await Promise.resolve()
    expect($fetch).toHaveBeenCalledTimes(1)
  })

  test("field labels in the entity's language", async () => {
    const mockPage = await getMockResource('node--page')
    store.$druxtSchema.labels = jest.fn(async (langcode) =>
      langcode === 'es'
        ? { 'node--page': { body: { label: 'Cuerpo', description: null } } }
        : {},
    )

    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
      langcode: 'es',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(
      wrapper.vm.schema.fields.find((field) => field.id === 'body').label,
    ).toStrictEqual({ text: 'Cuerpo', position: 'above' })
    expect(store.$druxtSchema.labels).toHaveBeenCalledWith('es')
  })

  test('missing schema', async () => {
    mocks.$nuxt.context.isDev = true
    const mockFile = await getMockResource('file--file')
    const wrapper = mountComponent({
      uuid: mockFile.data.id,
      type: 'file--file',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.schema).toBe(null)

    // In dev the module renders the resource it could not build a schema for.
    // The resource's own values belong to the backend, so the markup is
    // compared without them and the entity is named from its own data.
    const html = wrapper.html()
    expect(html).toContain(mockFile.data.id)
    expect(html).toContain('file--file')
    expect(
      html.replace(/<code>[\s\S]*?<\/code>/, '<code>{resource}</code>'),
    ).toMatchSnapshot()
  })

  test('a missing display names the resource type and the mode', async () => {
    const mockFile = await getMockResource('file--file')
    const wrapper = mountComponent({
      uuid: mockFile.data.id,
      type: 'file--file',
      mode: 'teaser',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.schemaError).toBe(undefined)
    expect(wrapper.find('druxtdebug-stub').attributes('summary')).toBe(
      "Missing display settings for 'file--file' in the 'teaser' view mode",
    )
  })

  test('a schema that fails to load shows the failure, not a missing display', async () => {
    const mockPage = await getMockResource('node--page')
    store.$druxtSchema.import = () =>
      Promise.reject(new Error('Request failed with status code 403'))
    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.schemaError).toBe('Request failed with status code 403')
    const debug = wrapper.find('druxtdebug-stub')
    expect(debug.attributes('summary')).toBe(
      "The display settings for 'node--page' in the 'default' view mode couldn't be loaded",
    )
    expect(debug.text()).toContain('Request failed with status code 403')
  })

  test("a refreshed schema Drupal doesn't have is a missing display", async () => {
    const mockPage = await getMockResource('node--page')
    store.$druxtSchema.import = () =>
      Promise.reject(
        Object.assign(new Error('No Druxt schema in Drupal.'), {
          code: 'DRUXT_SCHEMA_MISSING',
        }),
      )
    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.schemaError).toBe(undefined)
    expect(wrapper.find('druxtdebug-stub').attributes('summary')).toBe(
      "Missing display settings for 'node--page' in the 'default' view mode",
    )
  })

  test('a refetch whose schema fails to load drops the schema it had', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = mountComponent({
      uuid: mockPage.data.id,
      type: 'node--page',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(wrapper.vm.schema).toBeTruthy()

    store.$druxtSchema.import = () =>
      Promise.reject(new Error('Request failed with status code 403'))
    await wrapper.setProps({ mode: 'teaser' })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.schema).toBe(null)
    expect(wrapper.find('druxtdebug-stub').attributes('summary')).toBe(
      "The display settings for 'node--page' in the 'teaser' view mode couldn't be loaded",
    )
  })

  // test('deprecated', () => {
  //   expect(DruxtEntity.methods.isEmpty()).toBe(true)
  //   expect(DruxtEntity.methods.isEmpty(false)).toBe(true)
  //   expect(DruxtEntity.methods.isEmpty({ data: [] })).toBe(true)
  //   expect(DruxtEntity.methods.isEmpty({ data: false })).toBe(true)
  //   expect(DruxtEntity.methods.isEmpty({ data: [{}] })).toBe(false)
  // })
})
