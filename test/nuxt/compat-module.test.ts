import { afterEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, nextTick, ref, toRaw } from 'vue'
import type { Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import DruxtModule from '../../packages/compat/src/runtime/components/DruxtModule'
import { useNuxtApp } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { nest, payloadKeys, settle } from './helpers'

enableAutoUnmount(afterEach)

/** A 1.x custom module, as a site wrote one: `extends: DruxtModule`, a `druxt` option, `this` throughout. */
const legacyModule = (druxt: Record<string, unknown>, components: Record<string, Component> = {}, extra: Record<string, unknown> = {}) => nest(defineComponent({
  name: 'DruxtLegacy',
  extends: DruxtModule,
  components,
  data: () => ({ items: [] as string[], fetched: 0 }),
  druxt,
  ...extra,
} as never) as Component)

const fetching = {
  componentOptions: ({ lang }: { lang?: string }) => [['list', lang], ['default']],
  async fetchData(this: { items: string[], fetched: number }) {
    this.fetched += 1
    this.items = ['one', 'two']
  },
  propsData: ({ items }: { items: string[] }) => ({ items }),
}

describe('the 1.x DruxtModule on the 2.x contract', () => {
  it('runs the druxt option with the component as this, and hands a registered wrapper the propsData', async () => {
    const wrapper = await mountSuspended(legacyModule(fetching, {
      DruxtLegacyDefault: defineComponent({ props: { items: Array }, setup: (p) => () => h('p', { class: 'items' }, (p.items as string[]).join(',')) }),
    }))
    await settle(() => expect(wrapper.find('.items').exists()).toBe(true))
    expect(wrapper.find('.items').text()).toBe('one,two')
  })

  it('renders slots(h) through the 1.x h with Vue 2 data, with no wrapper of the site\'s', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      slots(this: { items: string[] }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
        return { default: () => h('ul', { attrs: { 'data-count': this.items.length }, class: 'legacy' }, this.items.map((item) => h('li', item))) }
      },
    }))
    await settle(() => expect(wrapper.find('ul.legacy').exists()).toBe(true))
    expect(wrapper.find('ul').attributes('data-count')).toBe('2')
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['one', 'two'])
  })

  it('reads an empty string given as the value as an empty string, never true', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      slots(this: { model: unknown }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
        return { default: () => h('p', { class: 'state' }, JSON.stringify(this.model)) }
      },
    }), { props: { value: '' } })
    await settle(() => expect(wrapper.find('.state').exists()).toBe(true))
    expect(wrapper.find('.state').text()).toBe('""')
  })

  it('exposes model, lang, fetchState and $fetch as 1.x did, and emits input for the value', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      slots(this: { model: unknown, lang: unknown, fetched: number, fetchState: { pending: boolean } }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
        return { default: () => h('p', { class: 'state' }, `${String(this.model)}:${String(this.lang)}:${this.fetched}:${String(this.fetchState.pending)}`) }
      },
    }), { props: { value: 'given', langcode: 'es' } })
    await settle(() => expect(wrapper.find('.state').exists()).toBe(true))
    expect(wrapper.find('.state').text()).toBe('given:es:1:false')
    const module = wrapper.findComponent({ name: 'DruxtLegacy' })
    await (module.vm as unknown as { $fetch: () => Promise<void> }).$fetch()
    await settle(() => expect(wrapper.find('.state').text()).toBe('given:es:2:false'))
    ;(module.vm as unknown as { model: unknown }).model = 'changed'
    await settle(() => expect(module.emitted('input')?.at(-1)).toEqual(['changed']))
    expect(module.emitted('update:modelValue')?.at(-1)).toEqual(['changed'])
  })

  it('renders DruxtDebug when fetchData returns this.error(), as a thrown error', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      fetchData(this: { error: (error: unknown) => never }) {
        return this.error(new Error('The 1.x way'))
      },
    }))
    await settle(() => expect(wrapper.text()).toContain('The 1.x way'))
  })

  it('hands the wrapper the 1.x value as its modelValue, and takes the parent\'s modelValue back as this.model', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      slots(this: { model: unknown }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
        return { default: () => h('p', { class: 'model' }, String(this.model)) }
      },
    }, {
      DruxtLegacyDefault: defineComponent({ props: { modelValue: String }, emits: ['update:modelValue'], setup: (p) => () => h('p', { class: 'wrapped' }, p.modelValue) }),
    }), { props: { value: 'given' } })
    await settle(() => expect(wrapper.find('.wrapped').exists()).toBe(true))
    expect(wrapper.find('.wrapped').text()).toBe('given')
    await wrapper.setProps({ modelValue: 'from-parent' })
    await settle(() => expect(wrapper.find('.wrapped').text()).toBe('from-parent'))
    expect((wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { model: unknown }).model).toBe('from-parent')
  })

  it('records a failed fetch in $fetchState.error, and this.error() outside a hook does not throw', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      async fetchData() {
        throw new Error('Drupal said no')
      },
    }))
    await settle(() => expect(wrapper.text()).toContain('Drupal said no'))
    const vm = wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { $fetchState: { pending: boolean, error: Error | null }, error: (error: unknown) => void }
    expect(vm.$fetchState.pending).toBe(false)
    expect(vm.$fetchState.error?.message).toBe('Drupal said no')
    expect(() => vm.error(new Error('later'))).not.toThrow()
    expect(vm.$fetchState.error?.message).toBe('later')
  })

  it('carries what fetchData wrote to data() in the payload, for a hydrating page to restore', async () => {
    await mountSuspended(legacyModule(fetching, {
      DruxtLegacyDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }))
    await settle()
    const data = useNuxtApp().payload.data as Record<string, { state?: { legacy?: Record<string, unknown> } }>
    const key = payloadKeys().find((k) => data[k]?.state?.legacy)
    expect(key).toBeDefined()
    expect(data[key!]!.state!.legacy).toEqual({ items: ['one', 'two'], fetched: 1 })
  })

  // Only fetchData sets the model here, as 1.x's DruxtView did. Nuxt 2 sent the whole of data(), the model with it.
  const setsModel = {
    ...fetching,
    async fetchData(this: { model: unknown, items: string[] }) {
      this.items = ['one']
      this.model = 'fetched'
    },
    slots(this: { model: unknown, component: { is: string, options: string[], settings: Record<string, unknown> } }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
      const { is, options, settings } = this.component
      return { default: () => h('p', { class: 'state' }, JSON.stringify([this.model, is, options, settings])) }
    },
    settings: () => ({ given: true }),
  }

  it('sends a model that fetchData set in the payload, and restores it for the module and its wrapper', async () => {
    const models: unknown[] = []
    const module = (key: string) => legacyModule({ ...setsModel, componentOptions: () => [[key]] }, {
      [`DruxtLegacy${key}`]: defineComponent({ props: { modelValue: { type: String, default: undefined } }, setup: (props) => () => {
        models.push(props.modelValue)
        return h('p', { class: 'model' }, props.modelValue)
      } }),
    })
    const first = await mountSuspended(module('Sent'))
    await settle(() => expect(first.find('.model').text()).toBe('fetched'))
    const nuxtApp = useNuxtApp()
    const key = payloadKeys().find((k) => (nuxtApp.payload.data[k] as { is?: string } | undefined)?.is === 'DruxtLegacySent')!
    const payload = structuredClone(toRaw(nuxtApp.payload.data[key]))
    first.unmount()
    await nextTick()
    models.length = 0
    nuxtApp.payload.data[key] = payload
    nuxtApp.isHydrating = true
    try {
      const hydrated = await mountSuspended(module('Sent'))
      expect([...new Set(models)]).toEqual(['fetched'])
      expect((hydrated.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { model: unknown }).model).toBe('fetched')
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  // Nothing unmounts a server's app, so its name keeps its entry apart from the other tests'.
  it('has this.component and the model for the markup the server renders after its fetch', async () => {
    const Page = legacyModule(setsModel, {}, { name: 'DruxtServed', async serverPrefetch(this: { $fetch: () => Promise<void> }) { await this.$fetch() } })
    const nuxtApp = useNuxtApp()
    const app = createSSRApp(Page)
    Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
    Object.assign(app._context.components, nuxtApp.vueApp._context.components)
    app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
    ;(app as unknown as { $nuxt: unknown }).$nuxt = nuxtApp
    const html = (await renderToString(app)).replaceAll('&quot;', '"')
    expect(html).toContain('["fetched","DruxtWrapper",["DruxtServedList","DruxtServedDefault"],{"given":true}]')
  })

  it('puts its data back after an overtaken fetch sets it last', async () => {
    let release = () => {}
    const first = new Promise<void>((resolve) => { release = resolve })
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      async fetchData(this: { lang: string, items: string[], model: unknown }) {
        const { lang } = this
        if (lang === 'en') await first
        this.items = [lang]
        this.model = lang
      },
    }, { DruxtLegacyDefault: defineComponent({ props: { items: Array }, setup: (p) => () => h('p', { class: 'items' }, (p.items as string[]).join(',')) }) }), { props: { langcode: 'en' } })
    await wrapper.setProps({ langcode: 'es' })
    await settle(() => expect(wrapper.find('.items').text()).toBe('es'))
    release()
    await settle()
    expect(wrapper.find('.items').text()).toBe('es')
    expect((wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { model: unknown }).model).toBe('es')
  })

  it('clears this.model when the parent sets its value, or its modelValue, to undefined', async () => {
    const state = { ...fetching, slots(this: { model: unknown }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
      return { default: () => h('p', { class: 'state' }, String(this.model)) }
    } }
    for (const prop of ['value', 'modelValue']) {
      const model = ref<string | undefined>('given')
      const Module = legacyModule(state)
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Module, { [prop]: model.value }) }))
      await settle(() => expect(wrapper.find('.state').text()).toBe('given'))
      model.value = undefined
      await settle(() => expect(wrapper.find('.state').text(), prop).toBe('undefined'))
    }
  })

  it('fetches again after this.error() outside a hook', async () => {
    const wrapper = await mountSuspended(legacyModule(fetching))
    await settle()
    const vm = wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { error: (error: unknown) => void, $fetch: () => Promise<void>, fetched: number, fetchState: { error: unknown } }
    vm.error(new Error('outside'))
    expect(vm.fetchState.error).toEqual(new Error('outside'))
    await vm.$fetch()
    await settle()
    expect(vm.fetchState.error).toBeNull()
    expect(vm.fetched).toBe(2)
  })

  // 0.26.0 gave a 1.x module two things for a store it reads from: `druxt.stored` and `this.isFetchCurrent()`.
  describe('druxt.stored and isFetchCurrent()', () => {
    const list = (h: (tag: unknown, data?: unknown, children?: unknown) => unknown, items: string[]) => h('p', { class: 'items' }, items.join(','))

    it('fetches again when stored says the store lost what the module shows, and shows what it has until then', async () => {
      const held = ref(true)
      let release: () => void = () => {}
      let fetches = 0
      const wrapper = await mountSuspended(legacyModule({
        async fetchData(this: { items: string[] }) {
          fetches += 1
          if (fetches === 2) await new Promise<void>((resolve) => { release = resolve })
          this.items = [`fetch ${fetches}`]
          held.value = true
        },
        stored: () => ({ key: 'page', held: held.value }),
        slots(this: { items: string[] }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
          return { default: () => list(h, this.items) }
        },
      }))
      await settle(() => expect(wrapper.find('.items').text()).toBe('fetch 1'))
      expect(fetches).toBe(1)

      // A flush: the store no longer holds what the module shows.
      held.value = false
      await settle(() => expect(fetches).toBe(2))
      expect(wrapper.find('.items').text()).toBe('fetch 1')
      release()
      await settle(() => expect(wrapper.find('.items').text()).toBe('fetch 2'))
      expect(fetches).toBe(2)
    })

    /**
     * A module that shows the page its `page` names, and what `stored` says of it. The test holds a fetch open with
     * `wait`, before the module asks whether its answer is current, and with `after`, once it has asked.
     */
    const paged = (held: { value: boolean }, wait: (fetch: number) => Promise<void> | void, check = false, after: (fetch: number) => Promise<void> | void = () => {}) => {
      const counted = { fetches: 0, shown: [] as string[] }
      const Module = legacyModule({
        async fetchData(this: { items: string[], page: string, lang: string, isFetchCurrent: (lang: string) => boolean }) {
          const [lang, page] = [this.lang, this.page]
          const fetch = counted.fetches += 1
          await wait(fetch)
          const current = !check || this.isFetchCurrent(lang)
          await after(fetch)
          if (!current) return
          counted.shown.push(`${page}, fetch ${fetch}`)
          this.items = [`${page}, fetch ${fetch}`]
        },
        stored(this: { page: string }) {
          return { key: this.page, held: held.value }
        },
        slots(this: { items: string[] }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
          return { default: () => list(h, this.items) }
        },
      }, {}, { data: () => ({ items: [] as string[], page: 'a' }) })
      return { Module, counted }
    }
    /** A promise the test resolves. */
    const gate = () => {
      let open: () => void = () => {}
      const closed = new Promise<void>((resolve) => { open = resolve })
      return { closed, open: () => open() }
    }

    // As a sign-in during a page's first fetch: the store held nothing for the module before the clear or after it.
    it('fetches again when the cache is cleared during its first fetch, before the store held anything for it', async () => {
      let release: () => void = () => {}
      const held = ref(false)
      const { Module, counted } = paged(held, (fetch) => (fetch === 1 ? new Promise<void>((resolve) => { release = resolve }) : undefined))
      const wrapper = await mountSuspended(Module)
      await settle(() => expect(counted.fetches).toBe(1))
      useDruxtStore().clearCache()
      release()
      await settle(() => expect(wrapper.find('.items').text()).toBe('a, fetch 2'))
      await settle()
      expect(counted.fetches).toBe(2)
    })

    it('fetches once more when the store loses what the module shows while a fetch is running', async () => {
      let release: () => void = () => {}
      const held = ref(true)
      const { Module, counted } = paged(held, (fetch) => (fetch === 2 ? new Promise<void>((resolve) => { release = resolve }) : undefined))
      const wrapper = await mountSuspended(Module)
      await settle(() => expect(wrapper.find('.items').text()).toBe('a, fetch 1'))
      void (wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { $fetch: () => Promise<void> }).$fetch()
      await settle(() => expect(counted.fetches).toBe(2))
      // The flush lands while the second fetch is out, and the store holds the answer again by the third.
      held.value = false
      await settle()
      held.value = true
      release()
      await settle(() => expect(wrapper.find('.items').text()).toBe('a, fetch 3'))
      await settle()
      expect(counted.fetches).toBe(3)
    })

    // The key half of isFetchCurrent(): the module moves to another page while the fetch for the first is out.
    it.each([
      ['refuses an answer for a key the module has left, and fetches for the new key', true, ['b, fetch 2']],
      ['fetches for the new key after a module took an answer for a key it has left', false, ['a, fetch 1', 'b, fetch 2']],
    ])('%s', async (_title, check, shown) => {
      const first = gate()
      const { Module, counted } = paged(ref(true), (fetch) => (fetch === 1 ? first.closed : undefined), check)
      const wrapper = await mountSuspended(Module)
      await settle(() => expect(counted.fetches).toBe(1))
      ;(wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { page: string }).page = 'b'
      await settle()
      first.open()
      await settle(() => expect(wrapper.find('.items').text()).toBe('b, fetch 2'))
      await settle()
      expect(counted.shown).toEqual(shown)
      expect(counted.fetches).toBe(2)
    })

    it('fetches once more after isFetchCurrent() refused an answer, though the key is the one the fetch started with', async () => {
      const [asking, asked] = [gate(), gate()]
      const { Module, counted } = paged(ref(true), (fetch) => (fetch === 1 ? asking.closed : undefined), true, (fetch) => (fetch === 1 ? asked.closed : undefined))
      const wrapper = await mountSuspended(Module)
      await settle(() => expect(counted.fetches).toBe(1))
      const vm = wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { page: string }
      // The module is on another page as the fetch asks, and back on the first as the fetch ends.
      vm.page = 'b'
      await settle()
      asking.open()
      await settle()
      vm.page = 'a'
      await settle()
      asked.open()
      await settle(() => expect(wrapper.find('.items').text()).toBe('a, fetch 2'))
      await settle()
      expect(counted.shown).toEqual(['a, fetch 2'])
      expect(counted.fetches).toBe(2)
    })

    // 1.x read the key again as a fetch ended: a key can include what the fetch itself set, such as the settings.
    it('fetches once for a key that includes what the fetch itself resolved', async () => {
      let fetches = 0
      const wrapper = await mountSuspended(legacyModule({
        componentOptions: () => [['default']],
        settings: () => ({ query: { include: 'uid' } }),
        async fetchData(this: { items: string[] }) {
          fetches += 1
          this.items = [`fetch ${fetches}`]
        },
        stored(this: { component: { settings: unknown } }) {
          return { key: JSON.stringify(this.component.settings), held: true }
        },
        slots(this: { items: string[] }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
          return { default: () => list(h, this.items) }
        },
      }))
      await settle(() => expect(wrapper.find('.items').text()).toBe('fetch 1'))
      await settle()
      expect(fetches).toBe(1)
      expect((wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { component: { settings: unknown } }).component.settings).toEqual({ query: { include: 'uid' } })
    })

    it('tells a fetch whether its answer is still for the language it started with', async () => {
      let release: () => void = () => {}
      const asked: string[] = []
      const wrapper = await mountSuspended(legacyModule({
        async fetchData(this: { items: string[], lang: string, isFetchCurrent: (lang: string) => boolean }) {
          const lang = this.lang
          asked.push(lang)
          if (lang === 'en') await new Promise<void>((resolve) => { release = resolve })
          if (this.isFetchCurrent(lang)) this.items = [lang]
        },
        slots(this: { items: string[] }, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
          return { default: () => list(h, this.items) }
        },
      }), { props: { langcode: 'en' } })
      await settle(() => expect(asked).toEqual(['en']))
      await wrapper.setProps({ langcode: 'es' })
      await settle(() => expect(wrapper.find('.items').text()).toBe('es'))
      // The English answer arrives last, and is not the module's.
      release()
      await settle()
      expect(wrapper.find('.items').text()).toBe('es')
      expect(asked).toEqual(['en', 'es'])
    })
  })

  // 1.x's own modules read `this.component.settings` and `this.component.options` once the fetch has ended.
  it('keeps this.component as 1.x built it, and the methods it was built with', async () => {
    type LegacyVm = {
      component: Record<string, unknown>
      getWrapperData: (name: string) => Promise<{ druxt: Record<string, unknown>, props: Record<string, unknown> }>
      getModuleComponents: () => unknown[]
      getModulePropsData: (wrapperProps?: Record<string, unknown>) => Record<string, unknown>
      getScopedSlots: () => Record<string, unknown>
    }
    const wrapper = await mountSuspended(legacyModule({
      componentOptions: () => [['wrapper']],
      propsData: () => ({ foo: 'bar', extra: 1 }),
      settings: (_vm: unknown, settings: Record<string, unknown>) => ({ ...settings, custom: true }),
      slots: (h: (tag: unknown, data?: unknown, children?: unknown) => unknown) => ({ default: () => h('div', ['test']) }),
    }, {
      DruxtLegacyWrapper: defineComponent({ druxt: { foo: 'bar' }, props: { foo: { type: null, default: undefined } }, setup: () => () => h('p', { class: 'wrapped' }) } as never),
    }), { attrs: { 'data-site': 'yes' } })
    await settle(() => expect(wrapper.find('.wrapped').exists()).toBe(true))
    const vm = wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as LegacyVm
    await settle(() => expect(vm.component.options).toEqual(['DruxtLegacyWrapper']))
    expect(vm.component).toStrictEqual({
      $attrs: { 'data-site': 'yes', 'langcode': undefined, 'extra': 1 },
      is: 'DruxtLegacyWrapper',
      options: ['DruxtLegacyWrapper'],
      props: { foo: 'bar' },
      propsData: { langcode: undefined, foo: 'bar', extra: 1 },
      settings: { foo: 'bar', custom: true },
      slots: ['default'],
    })

    const wrapperData = await vm.getWrapperData('DruxtLegacyWrapper')
    expect(wrapperData.druxt).toStrictEqual({ foo: 'bar' })
    expect(Object.keys(wrapperData.props)).toStrictEqual(['foo'])
    expect(await vm.getWrapperData('DruxtLegacyMissing')).toStrictEqual({ druxt: {}, props: {} })
    expect(vm.getModuleComponents()).toStrictEqual([{ global: true, name: 'DruxtLegacyWrapper', parts: ['Wrapper'] }])
    expect(vm.getModulePropsData(wrapperData.props)).toStrictEqual({
      $attrs: { 'data-site': 'yes', 'langcode': undefined, 'extra': 1 },
      props: { foo: 'bar' },
      propsData: { langcode: undefined, foo: 'bar', extra: 1 },
    })
    expect(Object.keys(vm.getScopedSlots())).toStrictEqual(['default'])
  })

  it('gives getScopedSlots() the default slot its parent passes, and this.component no candidates then', async () => {
    const wrapper = await mountSuspended(legacyModule({
      componentOptions: () => [['wrapper']],
      propsData: () => ({ foo: 'bar' }),
    }, {
      DruxtLegacyWrapper: defineComponent({ setup: () => () => h('p', { class: 'wrapped' }) }),
    }), { slots: { default: (data: { foo: string }) => h('em', { class: 'own' }, data.foo) } })
    await settle(() => expect(wrapper.find('em.own').text()).toBe('bar'))
    const vm = wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { component: Record<string, unknown>, getScopedSlots: () => Record<string, unknown> }
    expect(Object.keys(vm.getScopedSlots())).toStrictEqual(['default'])
    expect(vm.component).toMatchObject({ is: 'DruxtWrapper', options: [], settings: {}, slots: ['default'] })
  })

  // A 1.x parent binds `value` and `input`, as `v-model` compiled on Vue 2.
  describe('the 1.x input event', () => {
    /** A module whose wrapper emits what a click tells it to, under a parent that keeps what it hears. */
    const bound = async (emitted: (model: unknown) => unknown, start: unknown = null, keep: (heard: unknown) => unknown = (heard) => heard) => {
      const Module = legacyModule(fetching, {
        DruxtLegacyDefault: defineComponent({
          props: { modelValue: { type: null, default: undefined } },
          emits: ['update:modelValue'],
          setup: (p, { emit }) => () => h('button', { onClick: () => emit('update:modelValue', emitted(p.modelValue)) }),
        }),
      })
      const model = ref<unknown>(start)
      const heard: unknown[] = []
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(Module, { value: model.value, onInput: (value: unknown) => { heard.push(value); model.value = keep(value) } }),
      }))
      await settle(() => expect(wrapper.find('button').exists()).toBe(true))
      const vm = wrapper.findComponent({ name: 'DruxtLegacy' }).vm as unknown as { model: unknown }
      return { wrapper, model, heard, vm }
    }

    it('is emitted once for each update of the wrapper, and never for a value the parent set', async () => {
      const { wrapper, model, heard, vm } = await bound(() => ({ test: false }))
      model.value = { test: true }
      await settle(() => expect(vm.model).toEqual({ test: true }))
      expect(heard).toEqual([])

      await wrapper.find('button').trigger('click')
      await settle()
      expect(heard).toEqual([{ test: false }])
      expect(model.value).toEqual({ test: false })

      // A value the module sets itself, as after a fetch, still reaches the parent.
      vm.model = { fetched: true }
      await settle(() => expect(model.value).toEqual({ fetched: true }))
      expect(heard).toEqual([{ test: false }, { fetched: true }])
    })

    it('is heard once by a parent that keeps the value changed', async () => {
      const { wrapper, model, heard, vm } = await bound(() => ' new ', null, (value) => String(value).trim())
      await wrapper.find('button').trigger('click')
      await settle(() => expect(vm.model).toBe('new'))
      expect(heard).toEqual([' new '])
      expect(model.value).toBe('new')
    })

    it('tells the parent of a value the module clears, as an input of undefined', async () => {
      const { wrapper, model, heard, vm } = await bound(() => 'typed')
      await wrapper.find('button').trigger('click')
      await settle(() => expect(model.value).toBe('typed'))
      expect(heard).toEqual(['typed'])
      vm.model = undefined
      await settle(() => expect(heard).toHaveLength(2))
      expect(heard[1]).toBeUndefined()
      expect(model.value).toBeUndefined()
    })

    it('is emitted for each update of a wrapper that edits the model in place and emits it again', async () => {
      const edited = { count: 0 }
      const { wrapper, heard } = await bound((model) => {
        (model as { count: number }).count += 1
        return model
      }, edited)
      for (let click = 0; click < 3; click++) await wrapper.find('button').trigger('click')
      await settle()
      expect(heard).toHaveLength(3)
      // The parent's ref hands the object down as its reactive copy.
      expect(heard.every((value) => toRaw(value) === edited)).toBe(true)
      expect(edited.count).toBe(3)
    })
  })

  it('resolves a name in slots(h) against the module\'s own components', async () => {
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      slots(this: unknown, h: (tag: unknown, data?: unknown, children?: unknown) => unknown) {
        return { default: () => h('LegacyOwn', { props: { text: 'mine' } }) }
      },
    }, {
      LegacyOwn: defineComponent({ props: { text: String }, setup: (p) => () => h('em', { class: 'own' }, p.text) }),
    }))
    await settle(() => expect(wrapper.find('em.own').exists()).toBe(true))
    expect(wrapper.find('em.own').text()).toBe('mine')
  })

  it('resolves a name in slots(h) against the components of the module it extends', async () => {
    const base = defineComponent({
      name: 'LegacyBase',
      extends: DruxtModule,
      components: { LegacyInner: defineComponent({ setup: () => () => h('em', { class: 'inner' }, 'inherited') }) },
    } as never)
    const wrapper = await mountSuspended(legacyModule({
      ...fetching,
      slots: (h: (tag: unknown) => unknown) => ({ default: () => h('LegacyInner') }),
    }, {}, { extends: base }))
    await settle(() => expect(wrapper.find('em.inner').exists()).toBe(true))
  })
})
