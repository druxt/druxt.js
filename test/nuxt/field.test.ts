import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import { deprecate } from 'druxt'
import { getMockResource } from 'druxt-test-utils'
import Vuex from 'vuex'
import mockAxios from 'jest-mock-axios'

import DruxtModule from 'druxt/dist/components/DruxtModule.vue'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import { DruxtSchemaStore } from '../../../schema/src'
import DruxtEntity from '../../src/components/DruxtEntity.vue'
import DruxtField from '../../src/components/DruxtField.vue'

jest.mock('axios')

// Setup local vue instance.
const localVue = createLocalVue()
localVue.component('DruxtEntity', DruxtEntity)
localVue.use(Vuex)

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

const mountComponent = async ({
  data,
  entity,
  field,
  mode = 'default',
  options = {},
  schema,
}) => {
  data = data || { ...entity.attributes, ...entity.relationships }

  if (!schema) {
    schema = require(
      `../../../../test/__fixtures__/schemas/${entity.type}--${mode}--view.json`,
    )
  }

  const fieldSchema = schema.fields.find((element) => element.id === field)

  const propsData = {
    data: data[field],
    schema: {
      config: schema.config,
      ...fieldSchema,
    },
    value: data[field],
    relationship: !!entity.relationships[field],
  }

  return mount(DruxtField, { ...options, localVue, mocks, propsData, store })
}

describe('DruxtField', () => {
  beforeEach(() => {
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

  test('defaults', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'field_body',
      uuid: mockPage.data.id,
    })

    // Props.
    expect(wrapper.vm.errors).toStrictEqual([])
    expect(wrapper.vm.relationship).toBe(false)
    expect(wrapper.vm.schema).toStrictEqual(expect.any(Object))
    expect(wrapper.vm.options).toStrictEqual({})
    expect(wrapper.vm.value).toStrictEqual(expect.any(Object))

    // Fetch key.
    expect(
      DruxtField.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtField:field_body:default:view:0')

    // Data.
    expect(wrapper.vm.model).toStrictEqual(wrapper.vm.value)

    // Computed.
    expect(wrapper.vm.data).toStrictEqual(wrapper.vm.value)
    expect(wrapper.vm.isBoolean).toStrictEqual(false)
    expect(wrapper.vm.isDateTime).toStrictEqual(false)
    expect(wrapper.vm.isFile).toStrictEqual(false)
    expect(wrapper.vm.isImage).toStrictEqual(false)
    expect(wrapper.vm.isLink).toStrictEqual(false)
    expect(wrapper.vm.isMultiple).toStrictEqual(false)
    expect(wrapper.vm.isText).toStrictEqual(false)

    // DruxtModule
    expect(wrapper.vm.component).toStrictEqual({
      $attrs: {},
      is: 'DruxtWrapper',
      options: [],
      props: {},
      propsData: {},
      settings: {},
      slots: [],
    })

    // Slots.
    expect(Object.keys(wrapper.vm.getScopedSlots())).toStrictEqual([
      'label',
      'field-0',
      'default',
    ])

    const h = jest.fn()
    const slotsMock = {
      ...mocks,
      component: {
        options: ['DruxtFieldTest'],
      },
      label: {
        position: 'above',
        text: 'Label',
      },
      schema: {
        label: {
          text: 'Label',
        },
      },
    }
    expect(
      Object.keys(DruxtField.druxt.slots.call(slotsMock, h)),
    ).toStrictEqual(['label', 'label-above', 'field-0', 'default'])

    slotsMock.label.position = 'inline'
    slotsMock.$nuxt.context.isDev = true
    const slots = DruxtField.druxt.slots.call(slotsMock, h)
    expect(Object.keys(slots)).toStrictEqual([
      'label',
      'label-inline',
      'field-0',
      'default',
    ])
    slots.default({})
  })

  test('fetch key - finds its entity through slots', () => {
    // A component that renders whatever it is given in its slot, as a theme or
    // component library's layout does.
    const Slotted = {
      name: 'Slotted',
      render(h) {
        return h('div', this.$slots.default)
      },
    }
    // The field is in two nested slots, three levels below the component
    // that holds the entity.
    const Entity = {
      data: () => ({ entity: { id: 'abc', type: 'node--page' } }),
      render(h) {
        return h(Slotted, [
          h(Slotted, [
            h(DruxtField, {
              props: {
                schema: {
                  config: { schemaType: 'view' },
                  id: 'title',
                  settings: { display: {} },
                  type: 'string',
                },
              },
            }),
          ]),
        ])
      },
    }
    const wrapper = mount(Entity, {
      localVue,
      mocks,
      store,
      stubs: ['DruxtDebug'],
    })
    const field = wrapper.findComponent(DruxtField)

    expect(field.vm.$parent.$parent.$parent).toBe(wrapper.vm)
    expect(
      DruxtField.fetchKey.call(
        field.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtField:node--page:abc:title:view:0')
  })

  test("fetch key - one entity's field in a form and in each view mode has its own key", () => {
    // A full static site gives a component created in the browser the page's stored data for its key, so a form's
    // field with the key of the field the page rendered would show that field's formatter and never fetch.
    const schema = (mode, schemaType) => ({
      config: { mode, schemaType },
      id: 'field_ingredients',
      settings: { display: {} },
      type: 'string',
    })
    const Entity = {
      data: () => ({ entity: { id: 'abc', type: 'node--recipe' } }),
      render(h) {
        return h(
          'div',
          [
            ['default', 'view'],
            ['default', 'form'],
            ['card', 'view'],
          ].map(([mode, schemaType]) =>
            h(DruxtField, {
              key: mode + schemaType,
              props: { schema: schema(mode, schemaType) },
            }),
          ),
        )
      },
    }
    const wrapper = mount(Entity, {
      localVue,
      mocks,
      store,
      stubs: ['DruxtDebug'],
    })
    const keys = wrapper.findAllComponents(DruxtField).wrappers.map((field) =>
      DruxtField.fetchKey.call(
        field.vm,
        jest.fn(() => 0),
      ),
    )

    expect(keys).toStrictEqual([
      'DruxtField:node--recipe:abc:field_ingredients:default:view:0',
      'DruxtField:node--recipe:abc:field_ingredients:default:form:0',
      'DruxtField:node--recipe:abc:field_ingredients:card:view:0',
    ])
  })

  test('field_body - view', async () => {
    // Register custom wrapper component.
    localVue.component('DruxtFieldTextDefault', {
      render(h) {
        return h('slot')
      },
    })

    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'field_body',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtField.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtField:field_body:default:view:0')

    // Computed props.
    expect(wrapper.vm.data).toStrictEqual(wrapper.vm.model)
    expect(wrapper.vm.isBoolean).toStrictEqual(false)
    expect(wrapper.vm.isDateTime).toStrictEqual(false)
    expect(wrapper.vm.isFile).toStrictEqual(false)
    expect(wrapper.vm.isImage).toStrictEqual(false)
    expect(wrapper.vm.isLink).toStrictEqual(false)
    expect(wrapper.vm.isMultiple).toStrictEqual(false)
    expect(wrapper.vm.isText).toStrictEqual(false)

    // DruxtModule.
    expect(wrapper.vm.component.is).toBe('DruxtFieldTextDefault')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtFieldTextDefaultFieldBodyView',
      'DruxtFieldTextDefaultFieldBody',
      'DruxtFieldTextDefaultView',
      'DruxtFieldDefaultView',
      'DruxtFieldTextDefault',
      'DruxtFieldDefault',
    ])
    expect(Object.keys(wrapper.vm.value)).toStrictEqual([
      'value',
      'format',
      'processed',
    ])
  })

  test('schema change swaps the field to its form widget without a refetch', async () => {
    // A DruxtField re-rendered with the form schema kept the view schema its
    // first fetch() built propsData from, so it rendered read-only output.
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'field_body',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(wrapper.vm.component.propsData.schema.type).toBe('text_default')

    const formSchema = require('../../../../test/__fixtures__/schemas/node--page--default--form.json')
    const formField = formSchema.fields.find(
      (field) => field.id === 'field_body',
    )
    await wrapper.setProps({
      schema: { config: formSchema.config, ...formField },
    })

    expect(wrapper.vm.component.propsData.schema.type).toBe('text_textarea')
    expect(wrapper.vm.component.propsData.schema.config.schemaType).toBe('form')
    expect(wrapper.vm.$fetchState.pending).toBe(false)
  })

  test('boolean - form', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'status',
      schema: {
        config: { schemaType: 'form' },
        fields: [
          {
            id: 'status',
            type: 'boolean_checkbox',
          },
        ],
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Rendered element.
    expect(wrapper.vm.isBoolean).toBe(true)
    expect(wrapper.html()).toMatchSnapshot()

    // Input.
    const input = wrapper.find('input[type="checkbox"]')
    expect(input.exists()).toBe(true)
    expect(wrapper.vm.model).toBe(true)
    input.trigger('click')
    // expect(wrapper.vm.model).toBe(false)
  })

  test('datetime - form', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'created',
      schema: {
        config: { schemaType: 'form' },
        fields: [
          {
            id: 'created',
            settings: { display: {} },
            type: 'datetime_timestamp',
          },
        ],
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Rendered element.
    expect(wrapper.vm.isDateTime).toBe(true)
    // The instant is the entity's own, so it is taken out of the markup before
    // the snapshot and asserted against the entity below. A snapshot of the
    // whole thing would pin the test to one recording of the backend.
    expect(
      wrapper.html().split(mockPage.data.attributes.created).join('{created}'),
    ).toMatchSnapshot()

    // Input.
    const input = wrapper.find('input[type="datetime-local"]')
    expect(input.exists()).toBe(true)
    // The instant belongs to the backend's data, so asserting a literal pins
    // this test to one recording. What it covers is the conversion of the
    // entity's own value into the format a datetime-local input takes, so
    // compare the two: a widget rendering today's date would satisfy the
    // format on its own.
    expect(input.element.value).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$/,
    )
    expect(new Date(`${input.element.value}Z`).getTime()).toBe(
      new Date(mockPage.data.attributes.created).getTime(),
    )
    input.element.value = '2021-07-03T16:20'
    input.trigger('input')
    expect(wrapper.vm.model).toBe('2021-07-03T16:20+00:00')
  })

  test('file - view', async () => {
    const mockImage = await getMockResource('media--image')
    const wrapper = await mountComponent({
      components: { DruxtEntity },
      entity: mockImage.data,
      field: 'field_media_image',
      schema: {
        config: { schemaType: 'view' },
        fields: [
          {
            id: 'field_media_image',
            settings: { display: {} },
            type: 'file_default',
          },
        ],
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    const entity = wrapper.findComponent(DruxtEntity)
    expect(entity.exists()).toBe(true)
    await entity.vm.$options.fetch.call(entity.vm)

    // Rendered element.
    expect(wrapper.vm.isFile).toBe(true)
    expect(wrapper.html()).toMatchSnapshot()
  })

  test('image - view', async () => {
    const mockImage = await getMockResource('media--image')
    const wrapper = await mountComponent({
      components: { DruxtEntity },
      entity: mockImage.data,
      field: 'field_media_image',
      schema: {
        config: { schemaType: 'view' },
        fields: [
          {
            id: 'field_media_image',
            settings: { display: {} },
            type: 'image',
          },
        ],
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    const entity = wrapper.findComponent(DruxtEntity)
    expect(entity.exists()).toBe(true)
    await entity.vm.$options.fetch.call(entity.vm)

    // Rendered element.
    expect(wrapper.vm.isImage).toBe(true)
    expect(wrapper.html()).toMatchSnapshot()
  })

  test('image - view - size and text from the field item', async () => {
    const mockImage = await getMockResource('media--image')
    const { meta } = mockImage.data.relationships.field_media_image.data
    const mount = async (itemMeta) => {
      const entity = JSON.parse(JSON.stringify(mockImage.data))
      entity.relationships.field_media_image.data.meta = itemMeta
      const wrapper = await mountComponent({
        components: { DruxtEntity },
        entity,
        field: 'field_media_image',
        schema: {
          config: { schemaType: 'view' },
          fields: [
            {
              id: 'field_media_image',
              settings: { display: {} },
              type: 'image',
            },
          ],
        },
      })
      await wrapper.vm.$options.fetch.call(wrapper.vm)
      const file = wrapper.findComponent(DruxtEntity)
      await file.vm.$options.fetch.call(file.vm)
      return wrapper.find('img')
    }

    // Drupal gives each image field item its size, so the browser can keep
    // the image's space while it loads, and the text its editor wrote.
    expect(typeof meta.width).toBe('number')
    let img = await mount({ ...meta, alt: 'A quiche', title: 'Quiche' })
    expect(img.attributes('width')).toBe(String(meta.width))
    expect(img.attributes('height')).toBe(String(meta.height))
    expect(img.attributes('alt')).toBe('A quiche')
    expect(img.attributes('title')).toBe('Quiche')

    // An empty alt text marks a decorative image, and is kept.
    img = await mount({ ...meta, alt: '', title: '' })
    expect(img.attributes('alt')).toBe('')
    expect(img.attributes('title')).toBeUndefined()

    // An item without any of them gets none.
    img = await mount(undefined)
    expect(img.attributes('src')).toBeTruthy()
    for (const name of ['width', 'height', 'alt', 'title']) {
      expect(img.attributes(name)).toBeUndefined()
    }
  })

  test('link - view', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'field_link',
      schema: {
        config: { schemaType: 'view' },
        fields: [
          {
            id: 'field_link',
            settings: { display: {} },
            type: 'link',
          },
        ],
      },
      data: {
        field_link: {
          title: 'DruxtJS',
          uri: 'https://druxtjs.org',
        },
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Rendered element.
    expect(wrapper.vm.isLink).toBe(true)
    expect(wrapper.html()).toMatchSnapshot()
  })

  describe('link - view', () => {
    // Renders the route it was given, so tests can read it back.
    const NuxtLink = {
      name: 'NuxtLink',
      props: ['to'],
      render(h) {
        return h(
          'a',
          { attrs: { 'data-to': JSON.stringify(this.to) } },
          this.$slots.default,
        )
      },
    }

    const renderLink = async (link) => {
      const mockPage = await getMockResource('node--page')
      const wrapper = await mountComponent({
        entity: mockPage.data,
        field: 'field_link',
        schema: {
          config: { schemaType: 'view' },
          fields: [
            { id: 'field_link', settings: { display: {} }, type: 'link' },
          ],
        },
        data: { field_link: link },
        options: { stubs: { NuxtLink } },
      })
      await wrapper.vm.$options.fetch.call(wrapper.vm)
      const [element] = wrapper.element.firstElementChild.children
      return element
    }

    afterEach(() => {
      delete mocks.$druxt.settings.baseUrl
      delete mocks.$druxt.settings.proxy
    })

    test('links to the resolvable_uri, with its language prefix', async () => {
      const element = await renderLink({
        title: 'Acerca de Umami',
        uri: 'internal:/acerca-de-umami',
        resolvable_uri: '/spanish/acerca-de-umami',
      })
      expect(JSON.parse(element.dataset.to)).toStrictEqual({
        path: '/spanish/acerca-de-umami',
      })
      expect(element.textContent).toBe('Acerca de Umami')
    })

    test('renders a <nolink> item as text', async () => {
      const element = await renderLink({
        title: 'Heading',
        uri: 'route:<nolink>',
        resolvable_uri: '',
      })
      expect(element.tagName).toBe('SPAN')
      expect(element.textContent).toBe('Heading')
    })

    test.each(['internal:#details', 'internal:?tab=2'])(
      'keeps %s on the current page, in the current tab',
      async (uri) => {
        const element = await renderLink({ title: 'Details', uri })
        expect(JSON.parse(element.dataset.to)).toBe(
          uri.replace('internal:', ''),
        )
        expect(element.getAttribute('target')).toBeNull()
      },
    )

    test('links a file to Drupal, unless the files proxy serves it', async () => {
      mocks.$druxt.settings.baseUrl = 'https://api.umami.demo.druxtjs.org'
      const link = {
        title: 'Guide',
        uri: 'base:sites/default/files/guide.pdf',
        resolvable_uri: '/sites/default/files/guide.pdf',
      }

      let element = await renderLink(link)
      expect(element.getAttribute('href')).toBe(
        'https://api.umami.demo.druxtjs.org/sites/default/files/guide.pdf',
      )

      mocks.$druxt.settings.proxy = { files: true }
      element = await renderLink(link)
      expect(element.getAttribute('href')).toBe(
        '/sites/default/files/guide.pdf',
      )
    })

    test('routes an absolute URL on the Drupal host through the frontend router', async () => {
      mocks.$druxt.settings.baseUrl = 'https://api.umami.demo.druxtjs.org'
      const element = await renderLink({
        title: 'Recipes',
        uri: 'https://api.umami.demo.druxtjs.org/recipes?tag=12',
      })
      expect(JSON.parse(element.dataset.to)).toStrictEqual({
        path: '/recipes',
        query: { tag: '12' },
      })
    })
  })

  test('text - form', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'title',
      schema: {
        config: { schemaType: 'form' },
        fields: [
          {
            id: 'title',
            settings: { display: {} },
            type: 'string_textfield',
          },
        ],
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Rendered element.
    expect(wrapper.vm.isText).toBe(true)
    expect(wrapper.html()).toMatchSnapshot()

    // Input.
    const input = wrapper.find('input')
    expect(input.exists()).toBe(true)
    expect(wrapper.vm.model).toBe('About Umami')
    input.element.value = 'Test'
    input.trigger('input')
    expect(wrapper.vm.model).toBe('Test')
  })

  test('text - form: an emptied field stays empty through v-model', async () => {
    const mockPage = await getMockResource('node--page')
    const schema = {
      config: { schemaType: 'form' },
      id: 'title',
      settings: { display: {} },
      type: 'string_textfield',
    }
    const Parent = {
      template:
        "<DruxtField v-model='model' :schema='schema' :data='model' ref='field' />",
      components: { DruxtField },
      data: () => ({ model: mockPage.data.attributes.title, schema }),
    }
    const wrapper = mount(Parent, { localVue, mocks, store })
    const field = wrapper.vm.$refs.field
    await field.$options.fetch.call(field)

    // A site's own field component emits '' when its input is emptied, as
    // the contact form's did in #552. The '' goes up to the parent and comes
    // back down as the field's value, where a Boolean-typed prop read it as
    // `true`.
    field.$refs.component.$emit('input', '')
    await localVue.nextTick()
    await localVue.nextTick()

    expect(wrapper.vm.model).toBe('')
    expect(field.value).toBe('')
    expect(field.model).toBe('')
  })

  test('leaves the model watch of every other module in place', async () => {
    expect(typeof DruxtModule.watch.model).toBe('function')

    // A module the parent binds with v-model still reports its own changes.
    const DruxtTestModule = { name: 'DruxtTestModule', extends: DruxtModule }
    const Parent = {
      template: "<DruxtTestModule v-model='model' ref='module' />",
      components: { DruxtTestModule },
      data: () => ({ model: null }),
    }
    const wrapper = mount(Parent, {
      localVue,
      mocks,
      store,
      stubs: ['DruxtDebug'],
    })

    wrapper.vm.$refs.module.model = { fetched: true }
    await localVue.nextTick()

    expect(wrapper.vm.model).toStrictEqual({ fetched: true })
  })

  test('relationship - view', async () => {
    const mockArticle = await getMockResource('node--article')
    const wrapper = await mountComponent({
      entity: mockArticle.data,
      field: 'field_media_image',
      mode: 'card',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtField.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 0),
      ),
    ).toBe('DruxtField:field_media_image:card:view:0')

    // Computed props.
    expect(wrapper.vm.data).toStrictEqual(wrapper.vm.model)
    expect(wrapper.vm.isBoolean).toStrictEqual(false)
    expect(wrapper.vm.isDateTime).toStrictEqual(false)
    expect(wrapper.vm.isFile).toStrictEqual(false)
    expect(wrapper.vm.isImage).toStrictEqual(false)
    expect(wrapper.vm.isLink).toStrictEqual(false)
    expect(wrapper.vm.isMultiple).toStrictEqual(false)
    expect(wrapper.vm.isText).toStrictEqual(false)

    // DruxtModule.
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtFieldEntityReferenceEntityViewFieldMediaImageView',
      'DruxtFieldEntityReferenceEntityViewFieldMediaImage',
      'DruxtFieldEntityReferenceEntityViewView',
      'DruxtFieldDefaultView',
      'DruxtFieldEntityReferenceEntityView',
      'DruxtFieldDefault',
    ])
    expect(Object.keys(wrapper.vm.value)).toStrictEqual(['data', 'links'])
  })

  test('fallback - form', async () => {
    const mockPage = await getMockResource('node--page')
    const wrapper = await mountComponent({
      entity: mockPage.data,
      field: 'path',
      schema: {
        config: { schemaType: 'form' },
        fields: [
          {
            id: 'path',
            settings: { display: {} },
          },
        ],
      },
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Rendered element.
    expect(wrapper.html()).toMatchSnapshot()

    // Input.
    const textarea = wrapper.find('textarea')
    expect(textarea.exists()).toBe(true)
    // `pid` is a serial the install assigns, so the entity's own value is the
    // only stable thing to compare the model with.
    expect(wrapper.vm.model).toStrictEqual(mockPage.data.attributes.path)
    textarea.element.value = 'Test'
    textarea.trigger('input')
    expect(wrapper.vm.model).toBe('Test')
  })

  test('options - warns only when the deprecated prop is passed', async () => {
    deprecate.reset()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const { data: entity } = await getMockResource('node--page')
    const message =
      '[druxt-entity] The `options` prop of `DruxtField` is deprecated and has no effect. See https://druxtjs.org/modules/entity/deprecations#druxtfield-options-prop'

    await mountComponent({ entity, field: 'title' })
    expect(warn).not.toHaveBeenCalledWith(message)

    const schema = require('../../../../test/__fixtures__/schemas/node--page--default--view.json')
    const fieldSchema = schema.fields.find((o) => o.id === 'title')
    mount(DruxtField, {
      localVue,
      mocks,
      store,
      propsData: {
        options: {},
        schema: { config: schema.config, ...fieldSchema },
        value: entity.attributes.title,
      },
    })
    expect(warn).toHaveBeenCalledWith(message)
    warn.mockRestore()
  })
})
