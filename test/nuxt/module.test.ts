import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineAsyncComponent, defineComponent, h, ref, resolveComponent, Suspense, toRaw, useId, useModel, watch } from 'vue'
import type { Component, VNode } from 'vue'
import { createError, isNuxtError, refreshNuxtData, useNuxtApp, useState } from '#imports'
import { DRUXT_LANGUAGES_STATE, druxtModuleEmits, druxtModuleProps, useDruxtLanguages, useDruxtModule, useDruxtModuleContext } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract, DruxtModuleProps, DruxtModuleRun } from '@druxt/core/runtime'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'
import DruxtTestScriptSetup from './components/DruxtTestScriptSetup.vue'
import DruxtTestLanguages from './components/DruxtTestLanguages.vue'

// Unmounting runs Nuxt's onScopeDispose for useAsyncData, which purges the
// key's cached data; without it, tests sharing this file's one Vue app and
// mountSuspended()'s per-mount useId() reset would answer each other's keys.
enableAutoUnmount(afterEach)

/**
 * A module for the tests: an entity-like module whose contract each test
 * sets. Wrapper candidates are declared as the module's own local
 * `components`, not `global.components`: @nuxt/test-utils reuses one Vue
 * app's component registry for the whole file, so a global registration
 * from an earlier test would still answer this one.
 */
const testModule = (contract: DruxtModuleContract, components: Record<string, Component> = {}, props: Record<string, unknown> = {}) => nest(defineComponent({
  name: 'DruxtTest',
  props: { ...druxtModuleProps, ...props },
  emits: [...druxtModuleEmits],
  components,
  setup: (p) => useDruxtModule(p, contract),
}))

const article = { componentOptions: () => [['node--article', 'default'], ['default']] }

describe('useDruxtModule()', () => {
  it('renders the most specific registered wrapper', async () => {
    const wrapper = await mountSuspended(testModule(article, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'default') }),
      DruxtTestNodeArticle: defineComponent({ setup: () => () => h('p', 'article') }),
    }))
    await settle()
    expect(wrapper.text()).toBe('article')
  })

  it('delivers only the props the wrapper declares', async () => {
    const wrapper = await mountSuspended(testModule({ ...article, propsData: () => ({ entity: { id: 1 }, extra: 'x' }) }, {
      DruxtTestDefault: defineComponent({ props: { entity: Object }, setup: (p) => () => h('p', JSON.stringify(p.entity)) }),
    }))
    await settle()
    expect(wrapper.text()).toBe('{"id":1}')
    expect(wrapper.html()).not.toContain('extra')
  })

  it('falls back to DruxtWrapper, and renders a template slot with the propsData', async () => {
    const wrapper = await mountSuspended(testModule({ ...article, propsData: () => ({ title: 'Hello' }) }), {
      slots: { default: (data: { title: string }) => h('h1', data.title) },
    })
    await settle()
    expect(wrapper.find('h1').text()).toBe('Hello')
  })

  it('renders no element of its own', async () => {
    const wrapper = await mountSuspended(testModule(article, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }))
    await settle()
    expect(wrapper.html()).toBe('<p>x</p>')
  })

  // Nuxt calls the pipeline inside `useAsyncData()`, so a hook runs up to its first `await` before that returns.
  it('gives a hook no wrapper before its first await, and the wrapper once it has resolved', async () => {
    const seen: unknown[] = []
    let ctx: DruxtModuleContext | undefined
    const Default = defineComponent({ setup: () => () => h('p', 'default') })
    const wrapper = await mountSuspended(testModule({
      ...article,
      fetchConfig: async (given) => {
        ctx = given
        seen.push(given.wrapper.value, given.wrapperComponent.value)
        await Promise.resolve()
      },
    }, { DruxtTestDefault: Default }))
    await settle(() => expect(wrapper.html()).toBe('<p>default</p>'))
    expect(seen).toEqual([undefined, undefined])
    expect(ctx?.wrapper.value).toBe('DruxtTestDefault')
    expect(ctx?.wrapperComponent.value).toBe(Default)
  })

  it('runs again when a watched input changes', async () => {
    const fetchConfig = vi.fn()
    // The watch reads the prop, so the contract is built inside setup.
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: { ...druxtModuleProps, id: { type: Number, default: 1 } },
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { ...article, fetchConfig, watch: () => [p.id] }),
    })), { props: { id: 1 } })
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
    await wrapper.setProps({ id: 2 })
    await vi.waitFor(() => expect(fetchConfig).toHaveBeenCalledTimes(2))
  })

  it('does not re-run the pipeline when a watched value is structurally unchanged', async () => {
    const fetchConfig = vi.fn()
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: { ...druxtModuleProps, entity: { type: Object, default: () => ({ id: 1 }) } },
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { ...article, fetchConfig, watch: () => [p.entity] }),
    })), { props: { entity: { id: 1 } } })
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
    // A new object, same content: a parent re-rendering with a fresh literal must not refetch.
    await wrapper.setProps({ entity: { id: 1 } })
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
  })

  it('runs again when the language changes', async () => {
    const fetchConfig = vi.fn()
    const wrapper = await mountSuspended(testModule({ ...article, fetchConfig }, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }), { props: { langcode: 'en' } })
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
    await wrapper.setProps({ langcode: 'fr' })
    await vi.waitFor(() => expect(fetchConfig).toHaveBeenCalledTimes(2))
  })

  it('renders DruxtDebug with the status and URL when a request fails', async () => {
    const failure = { response: { status: 403, statusText: 'Forbidden' }, druxt: { url: 'https://drupal.test/jsonapi/node/article' } }
    const wrapper = await mountSuspended(testModule({ ...article, fetchConfig: () => { throw failure } }))
    // Until the JSON shows: DruxtDebug's folding JSON view loads asynchronously, and renders nothing until it has.
    await settle(() => expect(wrapper.text()).toContain('https://drupal.test/jsonapi/node/article'))
    expect(wrapper.text()).toContain('403: Forbidden')
  })

  it('renders DruxtDebug when fetchData fails', async () => {
    const failure = { response: { status: 500, statusText: 'Internal Server Error' } }
    const wrapper = await mountSuspended(testModule({ ...article, fetchData: () => { throw failure } }, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }))
    await settle()
    expect(wrapper.text()).toContain('500: Internal Server Error')
  })

  // Of Drupal's answer, the page is given the status's own reason phrase, and each error's status, title, detail and
  // source, as 1.x's `error.response.data.errors` held them.
  it('keeps the standard reason phrase and each error\'s status, title, detail and source, and nothing else of Drupal\'s answer', async () => {
    const errors = [{ status: '403', title: 'Forbidden', detail: 'Denied.', source: { pointer: '/data' }, meta: { trace: ['frame'] }, links: { via: { href: 'https://drupal.test/x' } }, code: 7 }]
    const failure = { response: { status: 403, statusText: 'Not allowed for you', data: { errors, meta: { omitted: 1 } } }, druxt: { url: 'https://drupal.test/jsonapi/node/article' } }
    const wrapper = await mountSuspended(testModule({ ...article, fetchConfig: () => { throw failure } }))
    await settle(() => expect(wrapper.text()).toContain('https://drupal.test/jsonapi/node/article'))
    expect(wrapper.text()).toContain('403: Forbidden')
    expect(wrapper.text()).not.toContain('Not allowed for you')
    const held = useNuxtApp().payload._errors as Record<string, { message?: string, data?: unknown } | undefined>
    const key = Object.keys(held).find((k) => k.startsWith('druxt:DruxtTest:') && (held[k]?.data as { url?: string } | undefined)?.url)
    expect(held[key!]?.message).toBe('403: Forbidden')
    expect(held[key!]?.data).toEqual({ url: 'https://drupal.test/jsonapi/node/article', errors: [{ status: '403', title: 'Forbidden', detail: 'Denied.', source: { pointer: '/data' } }] })
  })

  it('takes an error\'s title when Drupal answers a status with no standard reason phrase', async () => {
    const failure = { response: { status: 499, statusText: 'Odd', data: { errors: [{ status: '499', title: 'Client Closed' }] } } }
    const wrapper = await mountSuspended(testModule({ ...article, fetchData: () => { throw failure } }, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }))
    await settle(() => expect(wrapper.text()).toContain('499: Client Closed'))
    expect(wrapper.text()).not.toContain('Odd')
  })

  it('passes through an error a module already shaped, keeping its status and data', async () => {
    const wrapper = await mountSuspended(testModule({
      ...article,
      fetchConfig: () => { throw createError({ statusCode: 404, statusMessage: 'Not Found', data: { path: '/x' } }) },
    }))
    await settle()
    expect(wrapper.text()).toContain('Not Found')
    const errors = useNuxtApp().payload._errors as Record<string, { statusCode?: number, data?: unknown } | undefined>
    // Keys from watching tests linger, as their inputs make them the same across tests: pick the entry that holds an error.
    const key = Object.keys(errors).find((k) => k.startsWith('druxt:DruxtTest:') && errors[k])
    expect(errors[key!]?.statusCode).toBe(404)
    expect(errors[key!]?.data).toEqual({ path: '/x' })
  })

  // Vue reads `''` as `true` for a prop that lists Boolean before String.
  it('hands the wrapper an empty string as its model, never true', async () => {
    const Wrapper = defineComponent({ props: { modelValue: { type: null, default: undefined } }, setup: (p) => () => h('p', JSON.stringify(p.modelValue)) })
    const wrapper = await mountSuspended(testModule(article, { DruxtTestDefault: Wrapper }), { props: { modelValue: '' } })
    await settle()
    expect(wrapper.text()).toBe('""')
  })

  it('takes the model from a wrapper that declares update:modelValue, and passes it up', async () => {
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: '' } },
      emits: ['update:modelValue'],
      setup: (p, { emit }) => () => h('button', { onClick: () => emit('update:modelValue', 'changed') }, p.modelValue),
    })
    const wrapper = await mountSuspended(testModule(article, { DruxtTestDefault: Wrapper }), { props: { modelValue: 'start' } })
    await settle()
    expect(wrapper.text()).toBe('start')
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['changed']])
  })

  it('keeps a local model when the parent binds no v-model, and still emits it', async () => {
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        return () => h('p', model.value ?? 'none')
      },
    })
    const wrapper = await mountSuspended(testModule({ ...article, fetchConfig: (ctx) => { ctx.model.value = 'loaded' } }, { DruxtTestDefault: Wrapper }))
    await settle(() => expect(wrapper.text()).toBe('loaded'))
    expect(wrapper.emitted('update:modelValue')).toEqual([['loaded']])
  })

  it('follows a parent that binds v-model, both ways', async () => {
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        return () => h('button', { onClick: () => { model.value = 'changed' } }, model.value ?? 'none')
      },
    })
    const Module = testModule(article, { DruxtTestDefault: Wrapper })
    const value = ref('start')
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Module, { 'modelValue': value.value, 'onUpdate:modelValue': (next: string) => { value.value = next } }),
    }))
    await settle(() => expect(wrapper.text()).toBe('start'))
    await wrapper.find('button').trigger('click')
    await settle(() => expect(wrapper.text()).toBe('changed'))
    expect(value.value).toBe('changed')
    value.value = 'from parent'
    await settle(() => expect(wrapper.text()).toBe('from parent'))
  })

  it('renders what it writes for a parent bound to an empty value that never re-renders, as on the server', async () => {
    const firsts: unknown[] = []
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        firsts.push(model.value)
        return () => h('p', model.value ?? 'none')
      },
    })
    // Not nested: nest() leaves an undefined modelValue out, and this parent binds it.
    const Module = defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: Wrapper },
      setup: (p) => useDruxtModule(p, { ...article, fetchConfig: (ctx) => { ctx.model.value = 'loaded' } }),
    })
    let held: unknown
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Module, { 'modelValue': undefined, 'onUpdate:modelValue': (next: unknown) => { held = next } }),
    }))
    await settle(() => expect(wrapper.text()).toBe('loaded'))
    expect(firsts[0]).toBe('loaded')
    expect(held).toBe('loaded')
  })

  it('reads a parent\'s empty value after the parent rejected a write while its value was set', async () => {
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        return () => h('button', { onClick: () => { model.value = 'rejected' } }, model.value ?? 'none')
      },
    })
    const Module = testModule(article, { DruxtTestDefault: Wrapper })
    const value = ref<string | undefined>('start')
    // The parent binds v-model but drops every update.
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Module, { 'modelValue': value.value, 'onUpdate:modelValue': () => {} }),
    }))
    await settle(() => expect(wrapper.text()).toBe('start'))
    await wrapper.find('button').trigger('click')
    await settle()
    expect(wrapper.text()).toBe('start')
    value.value = undefined
    await settle(() => expect(wrapper.text()).toBe('none'))
  })

  // As DruxtField does for a field the editor emptied: the module itself writes undefined to its model.
  it('passes a model the module clears up to the parent, as an update of undefined', async () => {
    let context: DruxtModuleContext | undefined
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: undefined } },
      emits: ['update:modelValue'],
      setup: (p, { emit }) => () => h('button', { onClick: () => emit('update:modelValue', 'typed') }, p.modelValue ?? 'none'),
    })
    const Module = testModule({ ...article, fetchConfig: (ctx) => { context = ctx } }, { DruxtTestDefault: Wrapper })
    const value = ref<string | undefined>()
    const heard: unknown[] = []
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Module, { 'modelValue': value.value, 'onUpdate:modelValue': (next: string | undefined) => { heard.push(next); value.value = next } }),
    }))
    await settle(() => expect(wrapper.text()).toBe('none'))
    await wrapper.find('button').trigger('click')
    await settle(() => expect(wrapper.text()).toBe('typed'))
    expect(heard).toEqual(['typed'])
    context!.model.value = undefined
    await settle(() => expect(wrapper.text()).toBe('none'))
    expect(heard).toEqual(['typed', undefined])
    expect(value.value).toBeUndefined()
  })

  // A 1.x wrapper edits the model in place and emits it again. Vue's model drops a write of the value it holds.
  it('passes up each update of its wrapper, though the wrapper emits the object the module already holds', async () => {
    const Wrapper = defineComponent({
      props: { modelValue: { type: Object, default: undefined } },
      emits: ['update:modelValue'],
      setup: (p, { emit }) => () => h('button', {
        onClick: () => {
          const model = p.modelValue as { count: number }
          model.count += 1
          emit('update:modelValue', model)
        },
      }, String((p.modelValue as { count: number }).count)),
    })
    const Module = testModule(article, { DruxtTestDefault: Wrapper })
    const edited = { count: 0 }
    const heard: unknown[] = []
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Module, { 'modelValue': edited, 'onUpdate:modelValue': (next: unknown) => { heard.push(next) } }),
    }))
    await settle(() => expect(wrapper.find('button').exists()).toBe(true))
    for (let click = 0; click < 3; click++) await wrapper.find('button').trigger('click')
    expect(heard).toHaveLength(3)
    expect(heard.every((value) => value === edited)).toBe(true)
    expect(edited.count).toBe(3)
  })

  it('calls restore after restoring state from a payload it did not produce', async () => {
    const resource = ref<unknown>(null)
    const restore = vi.fn((ctx: DruxtModuleContext) => { ctx.model.value = resource.value })
    useNuxtApp().static.data['druxt:restore-hook:wrapper'] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['modelValue'], listens: false, state: { resource: { title: 'Restored' } },
    }
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ props: { modelValue: Object }, setup: (p) => () => h('p', (p.modelValue as { title?: string } | undefined)?.title ?? 'none') }) },
      setup: (p) => useDruxtModule(p, { ...article, key: () => 'restore-hook', state: { resource }, restore }),
    })))
    await settle()
    expect(restore).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toBe('Restored')
  })

  it('ignores update:modelValue from a wrapper that does not declare it', async () => {
    const Inner = defineComponent({ emits: ['update:modelValue'], setup: (_p, { emit }) => () => h('button', { onClick: () => emit('update:modelValue', 'changed') }) })
    // The wrapper's root is a component that emits; the wrapper itself declares nothing.
    const Wrapper = defineComponent({ setup: () => () => h(Inner) })
    const wrapper = await mountSuspended(testModule(article, { DruxtTestDefault: Wrapper }), { props: { modelValue: 'start' } })
    await settle()
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('wraps the resolved wrapper in an element when the wrapper prop asks for one', async () => {
    const wrapper = await mountSuspended(testModule(article, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }), { props: { wrapper: { component: 'section', class: 'x' } } })
    await settle()
    expect(wrapper.element.tagName).toBe('SECTION')
    expect(wrapper.classes()).toContain('x')
    expect(wrapper.find('p').text()).toBe('x')
  })

  it('renders the module\'s own slots when wrapper is false, even with a registered wrapper', async () => {
    const wrapper = await mountSuspended(testModule({ ...article, slots: () => ({ default: () => h('p', 'module output') }) }, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'wrapper') }),
    }), { props: { wrapper: false } })
    await settle()
    expect(wrapper.text()).toBe('module output')
    expect(wrapper.text()).not.toBe('wrapper')
  })

  it('resolves the registered wrapper once the wrapper prop stops being false', async () => {
    const wrapper = await mountSuspended(testModule({ ...article, slots: () => ({ default: () => h('p', 'module output') }) }, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'wrapper') }),
    }), { props: { wrapper: false } })
    await settle()
    expect(wrapper.text()).toBe('module output')
    await wrapper.setProps({ wrapper: true })
    await settle(() => expect(wrapper.text()).toBe('wrapper'))
    await wrapper.setProps({ wrapper: false })
    await settle(() => expect(wrapper.text()).toBe('module output'))
  })

  it('resolves the registered wrapper once the parent stops passing a default slot, and renders the slot when it returns', async () => {
    const Probe = testModule({ ...article, slots: () => ({ default: () => h('p', 'module output') }) }, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'wrapper') }),
    })
    const custom = ref(true)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Probe, null, custom.value ? { default: () => h('h1', 'template') } : undefined)]),
    }))
    await settle(() => expect(wrapper.find('h1').text()).toBe('template'))
    custom.value = false
    await settle(() => expect(wrapper.text()).toBe('wrapper'))
    custom.value = true
    await settle(() => expect(wrapper.find('h1').text()).toBe('template'))
  })

  it('lets a wrapper without props read the module context', async () => {
    const Wrapper = defineComponent({
      setup: () => {
        const context = useDruxtModuleContext()
        return () => h('p', context?.name)
      },
    })
    const wrapper = await mountSuspended(testModule(article, { DruxtTestDefault: Wrapper }))
    await settle()
    expect(wrapper.text()).toBe('DruxtTest')
  })

  it('prefers a langcode-specific wrapper', async () => {
    const wrapper = await mountSuspended(testModule(article, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'default') }),
      DruxtTestDefaultEn: defineComponent({ setup: () => () => h('p', 'en') }),
    }), { props: { langcode: 'en' } })
    await settle()
    expect(wrapper.text()).toBe('en')
  })

  it('falls back to druxt:<Name>:<path>:<useId()> when the contract has no inputs', async () => {
    matchAnyPath()
    await mountSuspended(testModule(article, {
      DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'x') }),
    }), { route: '/fallback-page' })
    await settle()
    const keys = payloadKeys()
    // The path keeps two prerendered pages, whose useId() sequences match, from sharing one entry.
    expect(keys.some((key) => key.startsWith('druxt:DruxtTest:/fallback-page:'))).toBe(true)
  })

  const keyed = (fetchConfig: () => unknown = () => {}) => nest(defineComponent({
    name: 'DruxtKeyed',
    props: { ...druxtModuleProps, name: String },
    emits: [...druxtModuleEmits],
    setup: (p) => useDruxtModule(p, { ...article, fetchConfig, watch: () => [p.name] }),
  }))
  const keyedKeys = () => payloadKeys().filter((k) => k.startsWith('druxt:DruxtKeyed'))

  it('keys two instances with different inputs apart', async () => {
    const Keyed = keyed()
    await mountSuspended(Keyed, { props: { name: 'main' } })
    await mountSuspended(Keyed, { props: { name: 'footer' } })
    await settle()
    const keys = keyedKeys()
    expect(keys).toHaveLength(2)
    expect(keys.some((k) => k.includes('"main"'))).toBe(true)
    expect(keys.some((k) => k.includes('"footer"'))).toBe(true)
  })

  it('keys an instance with a template apart from one without, so each renders its own way', async () => {
    const Keyed = nest(defineComponent({
      name: 'DruxtKeyed',
      props: { ...druxtModuleProps, name: String },
      emits: [...druxtModuleEmits],
      components: { DruxtKeyedDefault: defineComponent({ setup: () => () => h('p', 'wrapper') }) },
      setup: (p) => useDruxtModule(p, { ...article, watch: () => [p.name] }),
    }))
    // The template first: sharing its entry would leave the second with no wrapper resolved.
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [
        h(Keyed, { name: 'main' }, { default: () => h('h1', 'template') }),
        h(Keyed, { name: 'main' }),
      ]),
    }))
    await settle()
    expect(keyedKeys()).toHaveLength(2)
    expect(wrapper.find('h1').text()).toBe('template')
    expect(wrapper.find('p').text()).toBe('wrapper')
  })

  // The module core's README shows for a model from the parent: only an instance that loads shares its entry.
  it('renders each parent\'s own model, in instances with the same inputs', async () => {
    const load = vi.fn(async (id: string) => ({ title: `loaded ${id}` }))
    const Item = defineComponent({
      name: 'DruxtItemProbe',
      props: { ...druxtModuleProps, id: { type: String, required: true } },
      emits: [...druxtModuleEmits],
      setup(props) {
        const item = ref<unknown>()
        const id = useId()
        let fetched: unknown
        const given = ref(0)
        const owned = ref(!!props.modelValue)
        watch(() => props.modelValue, (value) => {
          if (!value || toRaw(value) === toRaw(fetched)) return
          owned.value = true
          given.value++
        })
        return useDruxtModule(props, {
          async fetchData(ctx) {
            const value = ctx.model.value
            if (value && toRaw(value) !== toRaw(fetched)) {
              item.value = value
              return
            }
            item.value = fetched = await load(props.id)
            ctx.model.value = item.value
          },
          restore(ctx) {
            const own = !ctx.model.value || toRaw(ctx.model.value) === toRaw(fetched)
            fetched = item.value
            if (own) ctx.model.value = item.value
          },
          slots: () => ({ default: () => h('p', (item.value as { title: string } | undefined)?.title) }),
          state: { item },
          watch: () => [props.id, given.value, ...(owned.value ? [id] : [])],
        })
      },
    })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [{ title: 'first' }, { title: 'second' }, undefined, undefined].map((modelValue) => h(Suspense, () => h(Item as Component, { id: 'one', modelValue })))),
    }))
    await settle(() => expect(wrapper.findAll('p').map((found) => found.text())).toEqual(['first', 'second', 'loaded one', 'loaded one']))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('shares one fetch between instances with the same inputs in one render', async () => {
    const fetchConfig = vi.fn()
    const Keyed = keyed(fetchConfig)
    await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Keyed, { name: 'main' }), h(Keyed, { name: 'main' })]),
    }))
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
    expect(keyedKeys()).toHaveLength(1)
  })

  it('writes under the new inputs\' key when an input changes, leaving another instance\'s entry alone', async () => {
    const fetchConfig = vi.fn()
    const nuxtApp = useNuxtApp()
    const Keyed = keyed(fetchConfig)
    const name = ref('main')
    await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Keyed, { name: 'main' }), h(Keyed, { name: name.value })]),
    }))
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
    const mainKey = keyedKeys().find((k) => k.includes('"main"'))!
    const main = nuxtApp.payload.data[mainKey]
    expect(main).toBeDefined()
    name.value = 'footer'
    await vi.waitFor(() => expect(keyedKeys().some((k) => k.includes('"footer"'))).toBe(true))
    await settle()
    expect(keyedKeys()).toHaveLength(2)
    expect(nuxtApp.payload.data[mainKey]).toBe(main)
    expect(nuxtApp.payload.data[keyedKeys().find((k) => k.includes('"footer"'))!]).toBeDefined()
    // One more run for the change: the key change and the watch do not both fetch.
    expect(fetchConfig).toHaveBeenCalledTimes(2)
  })

  it('restores the first entry again after an input changes and changes back, while another instance holds it', async () => {
    const fetchData = vi.fn()
    // As a generated site holds it: getCachedData answers the key from static data, so switching back fetches nothing.
    useNuxtApp().static.data['druxt:DruxtListing:["main"]:wrapper'] = {
      is: 'DruxtListingDefault', options: ['DruxtListingDefault'], settings: {}, wrapperProps: ['label'], listens: false, state: { label: 'Prerendered main' },
    }
    const Listing = nest(defineComponent({
      name: 'DruxtListing',
      props: { ...druxtModuleProps, name: String },
      emits: [...druxtModuleEmits],
      components: { DruxtListingDefault: defineComponent({ props: { label: String }, setup: (p) => () => h('p', { class: 'label' }, p.label) }) },
      setup: (p) => {
        const label = ref<string>()
        return useDruxtModule(p, {
          componentOptions: () => [['default']],
          fetchData: () => { fetchData(p.name); label.value = `Fetched ${p.name}` },
          propsData: () => ({ label: label.value }),
          state: { label },
          watch: () => [p.name],
        })
      },
    }))
    const name = ref('main')
    try {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Listing, { name: 'main' }), h(Listing, { name: name.value })]),
      }))
      const labels = () => wrapper.findAll('p.label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['Prerendered main', 'Prerendered main']))
      name.value = 'footer'
      await settle(() => expect(labels()).toEqual(['Prerendered main', 'Fetched footer']))
      name.value = 'main'
      await settle()
      expect(labels()).toEqual(['Prerendered main', 'Prerendered main'])
      expect(fetchData.mock.calls).toEqual([['footer']])
    } finally {
      delete useNuxtApp().static.data['druxt:DruxtListing:["main"]:wrapper']
    }
  })

  it('refresh() on the module context runs the pipeline again', async () => {
    const fetchConfig = vi.fn()
    let context: ReturnType<typeof useDruxtModuleContext>
    const Wrapper = defineComponent({
      setup: () => {
        context = useDruxtModuleContext()
        return () => h('p', 'x')
      },
    })
    await mountSuspended(testModule({ ...article, fetchConfig }, { DruxtTestDefault: Wrapper }))
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(1)
    await context!.refresh()
    expect(fetchConfig).toHaveBeenCalledTimes(2)
  })

  // Nuxt runs one read for the instances that share an entry: that of the first. In 1.x each read for itself.
  describe('the read of an instance that stops wanting it, while another waits on it', () => {
    /** A module whose read waits for `release()`. The hook sets nothing, or throws, once its run is overtaken. */
    const waiting = (overtaken: 'returns' | 'throws') => {
      const reads: string[] = []
      const releases: Array<() => void> = []
      const Shared = nest(defineComponent({
        name: 'DruxtShared',
        props: { ...druxtModuleProps, name: String },
        emits: [...druxtModuleEmits],
        components: { DruxtSharedDefault: defineComponent({ props: { label: String }, setup: (p) => () => h('p', { class: 'label' }, p.label) }) },
        setup: (p) => {
          const label = ref<string>()
          return useDruxtModule(p, {
            componentOptions: () => [['default']],
            fetchData: async (_ctx, _settings, run) => {
              const name = p.name
              reads.push(String(name))
              // The first read is slow. The next finds its answer in the store.
              if (reads.length === 1) await new Promise<void>((resolve) => { releases.push(resolve) })
              if (run.current()) label.value = `Fetched ${name}`
              else if (overtaken === 'throws') throw new Error('The module moved on.')
            },
            propsData: () => ({ label: label.value }),
            state: { label },
            watch: () => [p.name],
          })
        },
      }))
      return { Shared, reads, release: () => releases.forEach((done) => done()) }
    }

    it.each(['returns', 'throws'] as const)('is the other\'s once the first leaves the page: the overtaken hook %s', async (overtaken) => {
      const { Shared, reads, release } = waiting(overtaken)
      const shown = ref(true)
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [shown.value ? h(Shared, { name: 'main', key: 'first' }) : null, h(Shared, { name: 'main', key: 'second' }), h(Shared, { name: 'main', key: 'third' })]),
      }))
      await settle(() => expect(reads).toEqual(['main']))
      shown.value = false
      await settle()
      release()
      await settle(() => expect(wrapper.findAll('p.label').map((label) => label.text())).toEqual(['Fetched main', 'Fetched main']))
      expect(reads).toEqual(['main', 'main'])
    })

    it.each(['returns', 'throws'] as const)('is the other\'s once the first moves to other inputs: the overtaken hook %s', async (overtaken) => {
      const { Shared, reads, release } = waiting(overtaken)
      const name = ref('main')
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Shared, { name: name.value }), h(Shared, { name: 'main' })]),
      }))
      await settle(() => expect(reads).toEqual(['main']))
      name.value = 'footer'
      await settle()
      release()
      await settle(() => expect(wrapper.findAll('p.label').map((label) => label.text())).toEqual(['Fetched footer', 'Fetched main']))
      expect(reads).toEqual(['main', 'footer', 'main'])
    })

    it('reads no more once every instance has left the page', async () => {
      const { Shared, reads, release } = waiting('returns')
      const shown = ref(true)
      await mountSuspended(defineComponent({
        setup: () => () => h('div', shown.value ? [h(Shared, { name: 'main' }), h(Shared, { name: 'main' })] : []),
      }))
      await settle(() => expect(reads).toEqual(['main']))
      shown.value = false
      await settle()
      release()
      await settle()
      expect(reads).toEqual(['main'])
    })
  })

  // Nuxt keeps one handler for an entry that instances share: the one of the instance that made the entry. A refresh
  // is the read of the instance that asks for it.
  describe('refresh() on an entry that instances share', () => {
    const listing = (reads: string[], contexts: Array<ReturnType<typeof useDruxtModuleContext>>) => nest(defineComponent({
      name: 'DruxtShared',
      props: { ...druxtModuleProps, name: String },
      emits: [...druxtModuleEmits],
      components: {
        DruxtSharedDefault: defineComponent({
          props: { label: String },
          setup: (p) => {
            contexts.push(useDruxtModuleContext())
            return () => h('p', { class: 'label' }, p.label)
          },
        }),
      },
      setup: (p) => {
        const label = ref<string>()
        return useDruxtModule(p, {
          componentOptions: () => [['default']],
          // The hook checks its run, as a contract's hook should.
          fetchData: async (_ctx, _settings, run) => {
            reads.push(String(p.name))
            await Promise.resolve()
            if (run.current()) label.value = `Fetched ${p.name} (read ${reads.length})`
          },
          propsData: () => ({ label: label.value }),
          state: { label },
          watch: () => [p.name],
        })
      },
    }))

    it('reads for the instance that asked, when the one that made the entry has moved to other inputs', async () => {
      const reads: string[] = []
      const contexts: Array<ReturnType<typeof useDruxtModuleContext>> = []
      const Shared = listing(reads, contexts)
      const name = ref('main')
      // The first instance makes the entry for "main", and then moves to "footer".
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Shared, { name: name.value }), h(Shared, { name: 'main' })]),
      }))
      const labels = () => wrapper.findAll('p.label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['Fetched main (read 1)', 'Fetched main (read 1)']))
      name.value = 'footer'
      await settle(() => expect(labels()).toEqual(['Fetched footer (read 2)', 'Fetched main (read 1)']))
      await contexts[1]!.refresh()
      await settle()
      expect(reads).toEqual(['main', 'footer', 'main'])
      expect(labels()).toEqual(['Fetched footer (read 2)', 'Fetched main (read 3)'])
    })

    it('reads for the instance that asked, when the one that made the entry has left the page', async () => {
      const reads: string[] = []
      const contexts: Array<ReturnType<typeof useDruxtModuleContext>> = []
      const Shared = listing(reads, contexts)
      const shown = ref(true)
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [shown.value ? h(Shared, { name: 'main', key: 'first' }) : null, h(Shared, { name: 'main', key: 'second' })]),
      }))
      const labels = () => wrapper.findAll('p.label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['Fetched main (read 1)', 'Fetched main (read 1)']))
      shown.value = false
      await settle(() => expect(labels()).toEqual(['Fetched main (read 1)']))
      await contexts[1]!.refresh()
      await settle()
      expect(reads).toEqual(['main', 'main'])
      expect(labels()).toEqual(['Fetched main (read 2)'])
    })

    // Nuxt's own refresh names no instance, and runs the handler of the one that made the entry.
    it('reads each entry\'s own inputs for refreshNuxtData(), when the one that made an entry has moved on', async () => {
      const reads: string[] = []
      const Shared = listing(reads, [])
      const name = ref('main')
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Shared, { name: name.value }), h(Shared, { name: 'main' })]),
      }))
      const labels = () => wrapper.findAll('p.label').map((label) => label.text().replace(/ \(.*/, ''))
      await settle(() => expect(labels()).toEqual(['Fetched main', 'Fetched main']))
      name.value = 'footer'
      await settle(() => expect(labels()).toEqual(['Fetched footer', 'Fetched main']))
      reads.length = 0
      await refreshNuxtData()
      await settle()
      expect([...reads].sort()).toEqual(['footer', 'main'])
      expect(labels()).toEqual(['Fetched footer', 'Fetched main'])
    })

    it('reads for an instance on the page for refreshNuxtData(), when the one that made the entry has left', async () => {
      const reads: string[] = []
      const Shared = listing(reads, [])
      const shown = ref(true)
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [shown.value ? h(Shared, { name: 'main', key: 'first' }) : null, h(Shared, { name: 'main', key: 'second' })]),
      }))
      const labels = () => wrapper.findAll('p.label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['Fetched main (read 1)', 'Fetched main (read 1)']))
      shown.value = false
      await settle(() => expect(labels()).toEqual(['Fetched main (read 1)']))
      await refreshNuxtData()
      await settle()
      expect(labels()).toEqual(['Fetched main (read 2)'])
    })

    // The two instances have one key and the same inputs, so neither sees them change.
    it.each([
      ['asks its run', true],
      ['does not ask its run', false],
    ])('keeps what one instance\'s refresh read when another\'s, started before it, ends after it: the hook %s', async (_, asks) => {
      const contexts: Array<ReturnType<typeof useDruxtModuleContext>> = []
      const current: Record<number, boolean> = {}
      let release: () => void = () => {}
      const held = new Promise<void>((resolve) => { release = resolve })
      let reads = 0
      const Shared = nest(defineComponent({
        name: 'DruxtShared',
        props: druxtModuleProps,
        emits: [...druxtModuleEmits],
        components: {
          DruxtSharedDefault: defineComponent({
            props: { label: String },
            setup: (p) => {
              contexts.push(useDruxtModuleContext())
              return () => h('p', { class: 'label' }, p.label)
            },
          }),
        },
        setup: (p) => {
          const label = ref<string>()
          return useDruxtModule(p, {
            componentOptions: () => [['default']],
            key: () => `shared-refresh-${asks}`,
            fetchData: async (_ctx, _settings, run) => {
              const read = ++reads
              if (read === 2) await held
              current[read] = run.current()
              if (!asks || current[read]) label.value = `Read ${read}`
            },
            propsData: () => ({ label: label.value }),
            state: { label },
          })
        },
      }))
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Shared), h(Shared)]) }))
      const labels = () => wrapper.findAll('p.label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['Read 1', 'Read 1']))
      const overtaken = contexts[0]!.refresh()
      await vi.waitFor(() => expect(reads).toBe(2))
      await contexts[1]!.refresh()
      await settle(() => expect(labels()).toEqual(['Read 3', 'Read 3']))
      release()
      await overtaken
      await settle()
      expect(labels()).toEqual(['Read 3', 'Read 3'])
      expect(current).toEqual({ 1: true, 2: false, 3: true })
    })

    // The first read is slower than a refresh by each instance.
    it.each([
      ['asks its run', true],
      ['does not ask its run', false],
    ])('shows the newest read in both when an instance\'s first read ends after a refresh by each: the hook %s', async (_, asks) => {
      const contexts: DruxtModuleContext[] = []
      let release: () => void = () => {}
      const held = new Promise<void>((resolve) => { release = resolve })
      let reads = 0
      const Shared = nest(defineComponent({
        name: 'DruxtShared',
        props: druxtModuleProps,
        emits: [...druxtModuleEmits],
        components: { DruxtSharedDefault: defineComponent({ props: { label: String }, setup: (p) => () => h('p', { class: 'label' }, p.label) }) },
        setup: (p) => {
          const label = ref<string>()
          return useDruxtModule(p, {
            componentOptions: () => [['default']],
            key: () => `shared-slow-first-${asks}`,
            fetchData: async (ctx, _settings, run) => {
              if (!contexts.includes(ctx)) contexts.push(ctx)
              const read = ++reads
              if (read === 1) await held
              if (!asks || run.current()) label.value = `Read ${read}`
            },
            // Each instance reads its props as it is set up, before any read has ended.
            propsData: (ctx) => {
              if (ctx && !contexts.includes(ctx)) contexts.push(ctx)
              return { label: label.value }
            },
            state: { label },
          })
        },
      }))
      const mounting = mountSuspended(defineComponent({ setup: () => () => h('div', [h(Shared), h(Shared)]) }))
      await vi.waitFor(() => expect(reads).toBe(1))
      await contexts[0]!.refresh()
      const wrapper = await mounting
      const labels = () => wrapper.findAll('p.label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['Read 2', 'Read 2']))
      expect(contexts).toHaveLength(2)
      await contexts[1]!.refresh()
      await settle(() => expect(labels()).toEqual(['Read 3', 'Read 3']))
      release()
      await settle()
      expect(labels()).toEqual(['Read 3', 'Read 3'])
    })
  })

  it('refresh() starts a fresh run while the first is still in flight', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    // The first run's context: the wrapper has not rendered yet, so fetchConfig hands it out.
    let ctx: DruxtModuleContext | undefined
    const fetchConfig = vi.fn((c: DruxtModuleContext) => { ctx ??= c; return gate })
    mountSuspended(testModule({ ...article, fetchConfig })).catch(() => {})
    await vi.waitFor(() => expect(fetchConfig).toHaveBeenCalledTimes(1))
    const refreshed = ctx!.refresh()
    release()
    await refreshed
    await settle()
    expect(fetchConfig).toHaveBeenCalledTimes(2)
  })

  it('restores declared state from data already loaded, without running the pipeline', async () => {
    const fetchConfig = vi.fn()
    const resource = ref<unknown>(null)
    useNuxtApp().static.data['druxt:restored:wrapper'] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['resource'], listens: false, state: { resource: { title: 'Saved' } },
    }
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string }).title) }) },
      setup: (p) => useDruxtModule(p, { ...article, fetchConfig, key: () => 'restored', state: { resource }, propsData: () => ({ resource: resource.value }) }),
    })))
    await settle()
    expect(fetchConfig).not.toHaveBeenCalled()
    expect(wrapper.text()).toBe('Saved')
  })

  it('keeps a state ref live after a client run, instead of replacing it with a copy', async () => {
    const original = { title: 'x', greet: () => 'hi' }
    const resource = ref<unknown>(null)
    await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, {
        ...article,
        fetchConfig: () => { resource.value = original },
        state: { resource },
      }),
    })))
    await settle()
    // toRaw: ref() wraps an assigned object in its own reactive proxy, unrelated to the fix under test.
    expect(toRaw(resource.value)).toBe(original)
    expect((resource.value as typeof original).greet()).toBe('hi')
  })

  it('restores declared state during hydration, from the payload', async () => {
    const fetchConfig = vi.fn()
    const resource = ref<unknown>(null)
    const nuxtApp = useNuxtApp()
    nuxtApp.isHydrating = true
    nuxtApp.payload.data['druxt:hydrated:wrapper'] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['resource'], listens: false, state: { resource: { title: 'Hydrated' } },
    }
    try {
      const wrapper = await mountSuspended(nest(defineComponent({
        name: 'DruxtTest',
        props: druxtModuleProps,
        emits: [...druxtModuleEmits],
        components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string }).title) }) },
        setup: (p) => useDruxtModule(p, { ...article, fetchConfig, key: () => 'hydrated', state: { resource }, propsData: () => ({ resource: resource.value }) }),
      })))
      await settle()
      expect(fetchConfig).not.toHaveBeenCalled()
      expect(wrapper.text()).toBe('Hydrated')
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  it('runs the pipeline once when restore answers false, as a shared entry naming what the stores lack gives', async () => {
    const fetchData = vi.fn((_ctx: DruxtModuleContext) => { resource.value = { title: 'Read again' } })
    const resource = ref<unknown>(null)
    const nuxtApp = useNuxtApp()
    nuxtApp.isHydrating = true
    nuxtApp.payload.data['druxt:missed:wrapper'] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['resource'], listens: false, state: { resource: { title: 'Shared' } },
    }
    try {
      const wrapper = await mountSuspended(nest(defineComponent({
        name: 'DruxtTest',
        props: druxtModuleProps,
        emits: [...druxtModuleEmits],
        components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string } | null)?.title) }) },
        setup: (p) => useDruxtModule(p, { ...article, fetchData, key: () => 'missed', state: { resource }, restore: () => false, propsData: () => ({ resource: resource.value }) }),
      })))
      await settle(() => expect(wrapper.text()).toBe('Read again'))
      expect(fetchData).toHaveBeenCalledTimes(1)
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  it('reads again for an instance mounted after a cache clear, though the entry came from this app', async () => {
    // What the module reads lives in a store a cache clear empties, as a menu's links do.
    const held = new Set<string>()
    const fetchData = vi.fn(() => { held.add('read') })
    const contract = { ...article, fetchData, key: () => 'cleared', restore: () => held.has('read') }
    const Probe = testModule(contract)
    const first = await mountSuspended(Probe)
    await settle(() => expect(fetchData).toHaveBeenCalledTimes(1))
    // A cache clear, as a login or a logout makes, empties the store while the first instance stays on the page.
    useDruxtStore().clearCache()
    held.clear()
    const second = await mountSuspended(Probe)
    await settle(() => expect(fetchData).toHaveBeenCalledTimes(2))
    await settle()
    expect(fetchData).toHaveBeenCalledTimes(2)
    first.unmount()
    second.unmount()
  })

  it('reads again for an instance mounted after a cache clear, though the entry\'s read ended after it', async () => {
    const held = new Set<string>()
    let end = (): void => {}
    // The first read is out when the caches are cleared, so the store does not keep what it brings back.
    const fetchData = vi.fn(() => fetchData.mock.calls.length > 1 ? void held.add('read') : new Promise<void>((resolve) => { end = resolve }))
    const contract = { ...article, fetchData, key: () => 'crossed', restore: () => held.has('read') }
    const Probe = testModule(contract, { DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'shown') }) })
    const Peer = defineComponent({ setup: () => () => h(Suspense, null, { default: () => h(Probe) }) })
    const first = await mountSuspended(Peer)
    await settle(() => expect(fetchData).toHaveBeenCalledTimes(1))
    useDruxtStore().clearCache()
    end()
    await settle(() => expect(first.text()).toBe('shown'))
    const second = await mountSuspended(Probe)
    await settle(() => expect(fetchData).toHaveBeenCalledTimes(2))
    await settle()
    expect(fetchData).toHaveBeenCalledTimes(2)
    first.unmount()
    second.unmount()
  })

  // A `<script setup>` module renders what useDruxtModule() returns as a component, and can register a wrapper of
  // its own in `components`.
  it('finds a wrapper the module registers itself, when the module renders its contract as a component', async () => {
    const Local = defineComponent({
      name: 'DruxtLocalProbe',
      components: { DruxtLocalProbeDefault: defineComponent({ setup: () => () => h('h2', 'a local wrapper') }) },
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (props) => {
        const Contract = useDruxtModule(props, { componentOptions: () => [['default']] })
        return () => h(Contract as Component)
      },
    })
    const wrapper = await mountSuspended(nest(Local))
    await settle(() => expect(wrapper.find('h2').exists()).toBe(true))
    expect(wrapper.find('h2').text()).toBe('a local wrapper')
  })

  // Instances that share a key share its error, as one menu in a header and a footer does.
  it('shows a read again that succeeds, though an earlier one for the same key failed', async () => {
    const held = new Set<string>()
    let failing = false
    const fetchData = vi.fn(() => {
      if (failing) throw { response: { status: 500, statusText: 'Internal Server Error' } }
      held.add('read')
    })
    const contract = { ...article, fetchData, key: () => 'recovers', restore: () => held.has('read') }
    const Probe = testModule(contract, { DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'shown') }) })
    const first = await mountSuspended(Probe)
    await settle(() => expect(first.text()).toBe('shown'))
    // A cache clear empties the store, and the next instance's read fails.
    useDruxtStore().clearCache()
    held.clear()
    failing = true
    const second = await mountSuspended(Probe)
    await settle(() => expect(second.text()).toContain('500: Internal Server Error'))
    // Drupal is back, and a third instance reads again.
    failing = false
    const third = await mountSuspended(Probe)
    await settle(() => expect(fetchData).toHaveBeenCalledTimes(3))
    await settle()
    expect([first.text(), second.text(), third.text()]).toEqual(['shown', 'shown', 'shown'])
    for (const mounted of [first, second, third]) mounted.unmount()
  })

  // Two instances that mount in one render read again for one key. The second read ends first, with a result.
  it('keeps what one read again brought, when another for the same key fails after it', async () => {
    const held = new Set<string>()
    let fail: (error: unknown) => void = () => {}
    const fetchData = vi.fn(() => {
      // The first read after the clear waits, then fails. Every other read succeeds at once.
      if (fetchData.mock.calls.length === 2) return new Promise<void>((_resolve, reject) => { fail = reject })
      held.add('read')
    })
    const contract = { ...article, fetchData, key: () => 'two-read-again', restore: () => held.has('read') }
    const Probe = testModule(contract, { DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'shown') }) })
    const first = await mountSuspended(Probe)
    await settle(() => expect(first.text()).toBe('shown'))
    useDruxtStore().clearCache()
    held.clear()
    const pair = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Probe), h(Probe)]) }))
    await settle(() => expect(fetchData).toHaveBeenCalledTimes(3))
    fail({ response: { status: 500, statusText: 'Internal Server Error' } })
    await settle()
    expect(first.text()).toBe('shown')
    expect(pair.text()).not.toContain('500')
    expect(pair.findAll('p')).toHaveLength(2)
    first.unmount()
    pair.unmount()
  })

  // Several instances can read again for one key at once. The read that began last is the newest, whichever ends last.
  describe('reads again for the same key that overlap', () => {
    /** A module whose reads after its first wait for `end()`, by their number. */
    const probe = async (key: string) => {
      const held = new Set<string>()
      const ends = new Map<number, () => void>()
      let count = 0
      const Shared = nest(defineComponent({
        name: 'DruxtShared',
        props: druxtModuleProps,
        emits: [...druxtModuleEmits],
        components: { DruxtSharedDefault: defineComponent({ props: { label: String }, setup: (p) => () => h('p', p.label) }) },
        setup: (p) => {
          const label = ref<string>()
          return useDruxtModule(p, {
            componentOptions: () => [['default']],
            fetchData: async () => {
              const read = ++count
              if (read > 1) await new Promise<void>((resolve) => { ends.set(read, resolve) })
              held.add('read')
              label.value = `read ${read}`
            },
            propsData: () => ({ label: label.value }),
            restore: () => held.has('read'),
            state: { label },
            key: () => key,
          })
        },
      }))
      const first = await mountSuspended(Shared)
      await settle(() => expect(first.text()).toBe('read 1'))
      useDruxtStore().clearCache()
      held.clear()
      // The instances that mount now each find the stores empty, and read again.
      const [second, third] = [ref(true), ref(true)]
      const pair = await mountSuspended(defineComponent({ setup: () => () => h('div', [second.value ? h(Shared, { key: 2 }) : undefined, third.value ? h(Shared, { key: 3 }) : undefined]) }))
      await vi.waitFor(() => expect([...ends.keys()]).toEqual([2, 3]))
      const shown = () => [first, pair].flatMap((mounted) => mounted.findAll('p').map((p) => p.text()))
      return { first, pair, second, ends, shown, end: async (read: number) => { ends.get(read)!(); await settle() } }
    }

    it.each([[[2, 3]], [[3, 2]]])('shows the newest one\'s in every instance, when they end in the order %j', async (order) => {
      const { end, first, pair, shown } = await probe(`overlap-${order.join('-')}`)
      for (const read of order) await end(read)
      expect(shown()).toEqual(['read 3', 'read 3', 'read 3'])
      first.unmount()
      pair.unmount()
    })

    it('shows the newest one\'s, when an instance that left the page handed its read on', async () => {
      const { end, ends, first, pair, second, shown } = await probe('overlap-handed-on')
      second.value = false
      await settle()
      await end(2)
      await vi.waitFor(() => expect(ends.has(4)).toBe(true))
      await end(4)
      await end(3)
      expect(shown()).toEqual(['read 4', 'read 4'])
      first.unmount()
      pair.unmount()
    })
  })

  // A read again belongs to the instance that found the stores empty. Its answer is for the entry's other instances too.
  describe('a read again whose instance stops wanting it', () => {
    /** A module that reads again after a cache clear, when it mounts on an entry. Its second read waits for `release()`. */
    const probe = (key: string, overtaken: 'returns' | 'throws') => {
      const held = new Set<string>()
      let release: () => void = () => {}
      const waits = new Promise<void>((resolve) => { release = resolve })
      const reads: string[] = []
      const Shared = nest(defineComponent({
        name: 'DruxtShared',
        props: { ...druxtModuleProps, name: { type: String, default: 'main' } },
        emits: [...druxtModuleEmits],
        components: { DruxtSharedDefault: defineComponent({ props: { label: String }, setup: (p) => () => h('p', { class: 'label' }, p.label) }) },
        setup: (p) => {
          const label = ref<string>()
          return useDruxtModule(p, {
            componentOptions: () => [['default']],
            fetchData: async (_ctx, _settings, run) => {
              const name = p.name
              const read = reads.push(name)
              if (read === 2) await waits
              held.add(name)
              if (run.current()) label.value = `${name} ${read}`
              else if (overtaken === 'throws') throw new Error('The module moved on.')
            },
            propsData: () => ({ label: label.value }),
            restore: () => held.has(p.name),
            state: { label },
            key: () => `${key}-${p.name}`,
            watch: () => [p.name],
          })
        },
      }))
      const clear = () => { useDruxtStore().clearCache(); held.clear() }
      return { Shared, reads, clear, release: () => release() }
    }

    it.each(['returns', 'throws'] as const)('is the other\'s once it leaves the page: the overtaken hook %s', async (overtaken) => {
      const { Shared, reads, clear, release } = probe(`again-leaves-${overtaken}`, overtaken)
      const first = await mountSuspended(Shared)
      await settle(() => expect(first.text()).toBe('main 1'))
      clear()
      const second = await mountSuspended(Shared)
      await settle(() => expect(reads).toHaveLength(2))
      second.unmount()
      release()
      await settle()
      expect(first.text()).toBe('main 3')
      expect(reads).toHaveLength(3)
      first.unmount()
    })

    it.each(['returns', 'throws'] as const)('is the other\'s once it moves to other inputs: the overtaken hook %s', async (overtaken) => {
      const { Shared, reads, clear, release } = probe(`again-moves-${overtaken}`, overtaken)
      const first = await mountSuspended(Shared)
      await settle(() => expect(first.text()).toBe('main 1'))
      clear()
      const name = ref('main')
      const second = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Shared, { name: name.value })]) }))
      await settle(() => expect(reads).toHaveLength(2))
      name.value = 'footer'
      await settle(() => expect(second.text()).toBe('footer 3'))
      release()
      await settle()
      expect([first.text(), second.text()]).toEqual(['main 4', 'footer 3'])
      first.unmount()
      second.unmount()
    })

    it('reads no more once every instance has left the page', async () => {
      const { Shared, reads, clear, release } = probe('again-none', 'returns')
      const first = await mountSuspended(Shared)
      await settle(() => expect(first.text()).toBe('main 1'))
      clear()
      const second = await mountSuspended(Shared)
      await settle(() => expect(reads).toHaveLength(2))
      first.unmount()
      second.unmount()
      release()
      await settle()
      expect(reads).toHaveLength(2)
    })
  })

  // Nuxt keeps the error of the read before until the next one ends. 1.x showed its loading state meanwhile.
  // A failure in `fetchConfig` comes before any wrapper is chosen, and one in `fetchData` after.
  it.each(['fetchConfig', 'fetchData'] as const)('renders its loading state while it reads again after a failure in %s, not the earlier failure', async (hook) => {
    let open: () => void = () => {}
    let context: DruxtModuleContext | undefined
    let failing = true
    const fetchData = vi.fn(async (ctx: DruxtModuleContext) => {
      context = ctx
      // Every read after the first waits for the test.
      if (fetchData.mock.calls.length > 1) await new Promise<void>((resolve) => { open = resolve })
      if (failing) throw { response: { status: 500, statusText: 'Internal Server Error' } }
    })
    const Probe = testModule({ ...article, [hook]: fetchData }, { DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'shown') }) })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Probe)]) }))
    const main = () => wrapper.find('main').element.innerHTML
    await settle(() => expect(wrapper.text()).toContain('500: Internal Server Error'))

    // The read again is out: nothing of the failure before it is on the page.
    void context!.refresh()
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(2))
    await settle()
    expect(main()).toBe('<!--druxt-->')
    // It fails again, and the failure shows again.
    open()
    await settle(() => expect(wrapper.text()).toContain('500: Internal Server Error'))

    void context!.refresh()
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(3))
    await settle()
    expect(main()).toBe('<!--druxt-->')
    failing = false
    open()
    await settle(() => expect(main()).toBe('<p>shown</p>'))
  })

  // Nuxt makes an error of what a read throws, and a module can throw a plain object with a status.
  it('gives the error of a read again the shape of a first read\'s, with its status and a message', async () => {
    const held = new Set<string>()
    let failing = false
    const fetchData = () => {
      if (failing) throw { statusCode: 403, statusMessage: 'Forbidden' }
      held.add('read')
    }
    const Probe = testModule({ ...article, fetchData, key: () => 'refused', restore: () => held.has('read') }, { DruxtTestDefault: defineComponent({ setup: () => () => h('p', 'shown') }) })
    const first = await mountSuspended(Probe)
    await settle(() => expect(first.text()).toBe('shown'))
    useDruxtStore().clearCache()
    held.clear()
    failing = true
    const second = await mountSuspended(Probe)
    const errors = useNuxtApp().payload._errors as Record<string, unknown>
    const failure = () => Object.entries(errors).find(([key, error]) => key.includes('refused') && error)?.[1]
    await settle(() => expect(failure()).toBeTruthy())
    expect(isNuxtError(failure())).toBe(true)
    expect(failure()).toMatchObject({ statusCode: 403, message: 'Forbidden' })
    const channel = (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel
    await settle(() => expect(channel.snapshot().modules.find((m) => m.key?.includes('refused') && m.status === 'error')).toMatchObject({ statusCode: 403, error: 'Forbidden' }))
    for (const mounted of [first, second]) mounted.unmount()
  })

  it('drops a read again whose key changed while it ran, as a language switch mid-flight gives', async () => {
    // The first read, for the missed entry, waits until the test lets it go, after the input has changed.
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const resource = ref<unknown>(null)
    const fetchData = vi.fn(async (ctx: DruxtModuleContext) => {
      const input = (ctx.propsData.value as { input?: string }).input
      if (input === 'first') await held
      resource.value = { title: input }
    })
    const nuxtApp = useNuxtApp()
    nuxtApp.isHydrating = true
    nuxtApp.payload.data[`druxt:DruxtTest:${JSON.stringify(['first'])}:wrapper`] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['resource'], listens: false, state: { resource: { title: 'Shared' } },
    }
    try {
      const wrapper = await mountSuspended(nest(defineComponent({
        name: 'DruxtTest',
        props: { ...druxtModuleProps, input: { type: String, default: 'first' } },
        emits: [...druxtModuleEmits],
        components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string } | null)?.title) }) },
        setup: (p) => useDruxtModule(p, { ...article, fetchData, restore: () => false, state: { resource }, watch: () => [p.input], propsData: () => ({ resource: resource.value, input: p.input }) }),
      })))
      nuxtApp.isHydrating = false
      await wrapper.setProps({ input: 'second' })
      await settle(() => expect(wrapper.text()).toBe('second'))
      // The first read finishes after the switch: its result is for a key the module has left.
      release()
      await settle()
      expect(wrapper.text()).toBe('second')
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  // The key stays the same, so only the count of runs tells the two apart.
  it.each([
    ['gives its data', false],
    ['fails', true],
  ])('keeps what a refresh read when the read again it overtook ends after it and %s', async (_, fails) => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const resource = ref<unknown>(null)
    let ctx: DruxtModuleContext | undefined
    let reads = 0
    const fetchData = vi.fn(async (given: DruxtModuleContext) => {
      ctx = given
      const read = ++reads
      if (read === 1) {
        await held
        if (fails) throw { response: { status: 500, statusText: 'Internal Server Error' } }
      }
      resource.value = { title: `Read ${read}` }
    })
    const nuxtApp = useNuxtApp()
    const key = `overtaken-${fails}`
    nuxtApp.isHydrating = true
    nuxtApp.payload.data[`druxt:${key}:wrapper`] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['resource'], listens: false, state: { resource: { title: 'Shared' } },
    }
    try {
      const wrapper = await mountSuspended(nest(defineComponent({
        name: 'DruxtTest',
        props: druxtModuleProps,
        emits: [...druxtModuleEmits],
        components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string } | null)?.title) }) },
        setup: (p) => useDruxtModule(p, { ...article, fetchData, key: () => key, state: { resource }, restore: () => false, propsData: () => ({ resource: resource.value }) }),
      })))
      nuxtApp.isHydrating = false
      await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(1))
      await ctx!.refresh()
      await settle(() => expect(wrapper.text()).toBe('Read 2'))
      release()
      await settle()
      expect(wrapper.text()).toBe('Read 2')
      // What an instance that shares the key gets.
      expect(useNuxtData(`druxt:${key}:wrapper`).data.value).toMatchObject({ state: { resource: { title: 'Read 2' } } })
      expect(fetchData).toHaveBeenCalledTimes(2)
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  // 0.26.0's `isFetchCurrent()` rule, for a run of the pipeline itself: an answer that is no longer for what the
  // module shows does not become its data.
  it('keeps the current run\'s state when an older run, overtaken by a changed input, ends after it', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const resource = ref<unknown>(null)
    // Set by `restore()` alone, as an entity's model is: not declared state.
    const derived = ref('')
    const fetchData = vi.fn(async (ctx: DruxtModuleContext) => {
      const input = (ctx.propsData.value as { input?: string }).input
      if (input === 'first') await held
      resource.value = { title: input }
      derived.value = `from ${input}`
    })
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: { ...druxtModuleProps, input: { type: String, default: 'first' } },
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ props: { resource: Object, derived: String }, setup: (p) => () => h('p', `${(p.resource as { title: string } | null)?.title}, ${p.derived}`) }) },
      setup: (p) => useDruxtModule(p, {
        ...article,
        fetchData,
        restore: () => { derived.value = `from ${(resource.value as { title: string } | null)?.title}` },
        state: { resource },
        watch: () => [p.input],
        propsData: () => ({ resource: resource.value, derived: derived.value, input: p.input }),
      }),
    })))
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(1))
    await wrapper.setProps({ input: 'second' })
    await settle(() => expect(wrapper.text()).toBe('second, from second'))
    // The first run ends after the second: what its hook sets is for an input the module has left.
    release()
    await settle()
    expect(wrapper.text()).toBe('second, from second')
    expect(fetchData).toHaveBeenCalledTimes(2)
  })

  it('tells a hook whether its run is still the module\'s newest, as 0.x\'s isFetchCurrent() did', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const answered: Array<[string | undefined, boolean]> = []
    const configured: boolean[] = []
    const fetchData = vi.fn(async (ctx: DruxtModuleContext, _settings: unknown, run: DruxtModuleRun) => {
      const input = (ctx.propsData.value as { input?: string }).input
      if (input === 'first') await held
      answered.push([input, run.current()])
    })
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: { ...druxtModuleProps, input: { type: String, default: 'first' } },
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, {
        ...article,
        fetchConfig: (_ctx, run) => { configured.push(run.current()) },
        fetchData,
        watch: () => [p.input],
        propsData: () => ({ input: p.input }),
      }),
    })))
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(1))
    await wrapper.setProps({ input: 'second' })
    await settle(() => expect(answered).toEqual([['second', true]]))
    release()
    await settle(() => expect(answered).toHaveLength(2))
    // The first run's answer is for an input the module has left.
    expect(answered[1]).toEqual(['first', false])
    expect(configured).toEqual([true, true])
  })

  // 0.26.0's case for #940: the language changes while the first language's read is out.
  it('shows the new language\'s data when the language changes during a read, whichever read ends last', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const resource = ref<unknown>(null)
    const fetchData = vi.fn(async (ctx: DruxtModuleContext) => {
      const lang = ctx.lang.value
      if (lang === 'en') await held
      resource.value = { title: `In ${lang}` }
    })
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string } | null)?.title) }) },
      setup: (p) => useDruxtModule(p, { ...article, fetchData, state: { resource }, propsData: () => ({ resource: resource.value }) }),
    })), { props: { langcode: 'en' } })
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(1))
    await wrapper.setProps({ langcode: 'es' })
    await settle(() => expect(wrapper.text()).toBe('In es'))
    release()
    await settle()
    expect(wrapper.text()).toBe('In es')
  })

  // 0.25.0 kept a module's content on the page while it fetched again (#789).
  it('keeps its content while it reads again, for a changed input and for a refresh', async () => {
    let open: () => void = () => {}
    let context: DruxtModuleContext | undefined
    const resource = ref<unknown>(null)
    const fetchData = vi.fn(async (ctx: DruxtModuleContext) => {
      context = ctx
      const input = (ctx.propsData.value as { input?: string }).input
      // Every read after the first waits for the test.
      if (fetchData.mock.calls.length > 1) await new Promise<void>((resolve) => { open = resolve })
      resource.value = { title: `${input}, read ${fetchData.mock.calls.length}` }
    })
    const wrapper = await mountSuspended(nest(defineComponent({
      name: 'DruxtTest',
      props: { ...druxtModuleProps, input: { type: String, default: 'first' } },
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ props: { resource: Object }, setup: (p) => () => h('p', (p.resource as { title: string } | null)?.title) }) },
      setup: (p) => useDruxtModule(p, { ...article, fetchData, state: { resource }, watch: () => [p.input], propsData: () => ({ resource: resource.value, input: p.input }) }),
    })))
    await settle(() => expect(wrapper.text()).toBe('first, read 1'))
    const before = wrapper.html()

    await wrapper.setProps({ input: 'second' })
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(2))
    await settle()
    expect(wrapper.html()).toBe(before)
    open()
    await settle(() => expect(wrapper.text()).toBe('second, read 2'))

    const shown = wrapper.html()
    void context!.refresh()
    await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(3))
    await settle()
    expect(wrapper.html()).toBe(shown)
    open()
    await settle(() => expect(wrapper.text()).toBe('second, read 3'))
  })

  // The server's half is test/standalone/shared.test.ts: only a real server render runs no watcher after setup.
  it.each([2, 3])('restores the same entry into each of %i instances with the same inputs during hydration, with no request', async (count) => {
    const fetchConfig = vi.fn()
    const nuxtApp = useNuxtApp()
    nuxtApp.isHydrating = true
    nuxtApp.payload.data['druxt:shared:wrapper'] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: ['items'], listens: false, state: { items: ['First', 'Second', 'Third'] },
    }
    // Each instance's own state ref, as a contract built in setup holds it.
    const Shared = nest(defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ props: { items: Array }, setup: (p) => () => h('ul', (p.items as string[]).map((item) => h('li', item))) }) },
      setup: (p) => {
        const items = ref<string[]>([])
        return useDruxtModule(p, { ...article, fetchConfig, key: () => 'shared', state: { items }, propsData: () => ({ items: items.value }) })
      },
    }))
    try {
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', Array.from({ length: count }, () => h(Shared))) }))
      await settle()
      expect(wrapper.findAll('ul').map((list) => list.findAll('li').map((item) => item.text()))).toEqual(Array.from({ length: count }, () => ['First', 'Second', 'Third']))
      expect(fetchConfig).not.toHaveBeenCalled()
      expect(payloadKeys().filter((key) => key.startsWith('druxt:shared'))).toEqual(['druxt:shared:wrapper'])
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  // A regression guard, settled in a browser: the server renders the parent before the module's setup emits, and never
  // again, so the parent's own markup shows the model only after hydration, and the first client render matches.
  it('renders a parent bound to an empty ref without the model at hydration, and with it after, with no mismatch', async () => {
    const nuxtApp = useNuxtApp()
    nuxtApp.isHydrating = true
    nuxtApp.payload.data['druxt:parent-text:wrapper'] = {
      is: 'DruxtTestDefault', options: ['DruxtTestDefault'], settings: {}, wrapperProps: [], listens: false, state: { route: { label: 'Restored' } },
    }
    const Restoring = nest(defineComponent({
      name: 'DruxtTest',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      components: { DruxtTestDefault: defineComponent({ setup: () => () => h('span') }) },
      setup: (p) => {
        const route = ref<{ label: string } | undefined>()
        return useDruxtModule(p, { ...article, key: () => 'parent-text', state: { route }, restore: (ctx) => { ctx.model.value = route.value } })
      },
    }))
    const texts: string[] = []
    const logged = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
    try {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => {
          const value = ref<{ label: string } | undefined>()
          return () => {
            texts.push(String(value.value?.label))
            return h('div', [h('p', { class: 'parent' }, String(value.value?.label)), h(Restoring, { 'modelValue': value.value, 'onUpdate:modelValue': (next: { label: string }) => { value.value = next } })])
          }
        },
      }))
      await settle()
      expect(texts[0]).toBe('undefined')
      expect(wrapper.find('p.parent').text()).toBe('Restored')
      expect(logged.flatMap((spy) => spy.mock.calls).filter(([message]) => /hydration|mismatch/i.test(String(message)))).toEqual([])
    } finally {
      nuxtApp.isHydrating = false
    }
  })

  it('reports a module without a name once in development, naming its file, and names it DruxtUnnamed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let name: string | undefined
    // Nested: mountSuspended's own clone always has a name, so an unnamed module needs a real, separate instance.
    const Unnamed = nest(defineComponent({
      props: druxtModuleProps,
      __file: 'components/druxt/Unnamed.ts',
      setup: (p: DruxtModuleProps) => useDruxtModule(p, { fetchConfig: (ctx) => { name = ctx.name } }),
    } as Parameters<typeof defineComponent>[0]))
    await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Unnamed), h(Unnamed)]) }))
    await settle()
    const reports = error.mock.calls.filter(([message]) => String(message).includes('needs a `name`'))
    expect(reports).toHaveLength(1)
    expect(reports[0]![0]).toContain('components/druxt/Unnamed.ts')
    expect(name).toBe('DruxtUnnamed')
    error.mockRestore()
  })

  it('takes a <script setup> module\'s name from its file, and renders it from its template', async () => {
    const DruxtTestScriptSetupDefault = defineComponent({ props: { title: String }, setup: (p) => () => h('h2', p.title) })
    useNuxtApp().vueApp.component('DruxtTestScriptSetupDefault', DruxtTestScriptSetupDefault)
    const warn = vi.spyOn(console, 'warn')
    const wrapper = await mountSuspended(nest(DruxtTestScriptSetup as Component))
    await settle(() => expect(wrapper.find('h2').exists()).toBe(true))
    expect(wrapper.find('h2').text()).toBe('From script setup')
    expect(warn.mock.calls.filter(([message]) => String(message).includes('never rendered'))).toHaveLength(0)
  })

  it('warns once when a <script setup> module\'s file name is not the name it is registered under', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // As components/druxt/Nested.vue: the compiler names it Nested, and Nuxt registers it as DruxtNested.
    const nested = (file: string) => defineComponent({ __name: file, props: druxtModuleProps, setup: (p: DruxtModuleProps) => useDruxtModule(p, {}) } as Parameters<typeof defineComponent>[0])
    const Direct = nested('Nested')
    const Lazy = nested('LazyLoaded')
    const app = useNuxtApp().vueApp
    app.component('DruxtNested', Direct)
    // A global Nuxt component is registered as an async wrapper.
    app.component('DruxtLazyLoaded', defineAsyncComponent(() => Promise.resolve(Lazy)))
    const named = nested('DruxtNamedRight')
    app.component('DruxtNamedRight', named)
    await mountSuspended(defineComponent({
      setup: () => () => h('div', ['DruxtNested', 'DruxtNested', 'DruxtLazyLoaded', 'DruxtNamedRight'].map((component) => h(resolveComponent(component) as Component))),
    }))
    await settle()
    const reports = warn.mock.calls.map(([message]) => String(message)).filter((message) => message.includes('from its file'))
    expect(reports).toEqual([
      expect.stringContaining('DruxtNested takes its module name, Nested, from its file'),
      expect.stringContaining('DruxtLazyLoaded takes its module name, LazyLoaded, from its file'),
    ])
    expect(reports[0]).toContain("defineOptions({ name: 'DruxtNested' })")
  })

  it('warns in development when a module never renders its render function', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await mountSuspended(nest(defineComponent({
      name: 'DruxtTestDestructured',
      props: druxtModuleProps,
      setup: (p) => {
        // As a module that expects an object back: useDruxtModule() returns the render function itself.
        const { render } = useDruxtModule(p, {}) as unknown as { render?: () => VNode }
        return render
      },
    })))
    await settle()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('DruxtTestDestructured never rendered'))
  })

  it('hands the hooks the client and the store, which a hook reads after an await', async () => {
    let seen: { client: unknown, store: unknown } | undefined
    await mountSuspended(testModule({
      ...article,
      async fetchData(ctx) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        seen = { client: ctx.client, store: ctx.store }
      },
    }))
    await settle(() => expect(seen).toBeDefined())
    expect(seen!.client).toBe(useNuxtApp().$druxt)
    expect(seen!.store).toBe(useDruxtStore())
  })
})

// What a site's component imports to read the site's languages, as @druxt/blocks does.
describe('useDruxtLanguages(), from @druxt/core/runtime', () => {
  it('gives a component the languages the build read, and the default language', async () => {
    // As a build of a site serving English unprefixed and Spanish under es would hold them.
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'es' }]
    const wrapper = await mountSuspended(defineComponent({
      setup: () => {
        const { languages, defaultLangcode } = useDruxtLanguages()
        return () => h('p', JSON.stringify({ languages: languages.value, defaultLangcode: defaultLangcode.value ?? null }))
      },
    }))
    expect(JSON.parse(wrapper.text())).toEqual({ languages: [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'es' }], defaultLangcode: 'en' })
  })

  // 0.26.0 read the default language from Drupal, whatever its prefix. A site with every language under a prefix
  // has one too, and a request without a langcode asks for it.
  it('gives the default language the build marked, when every language is prefixed', async () => {
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: 'en', default: true }, { langcode: 'es', prefix: 'es' }]
    const wrapper = await mountSuspended(defineComponent({
      setup: () => {
        const { defaultLangcode } = useDruxtLanguages()
        return () => h('p', defaultLangcode.value ?? 'none')
      },
    }))
    expect(wrapper.text()).toBe('en')
  })

  // The client has the site's `prefixes` and `defaultLangcode` options over what the build read. A request and a
  // link follow the client, so the list a component reads has to agree with it.
  it('follows the prefixes and the default language the site\'s options give the client', async () => {
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }]
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'spanish', fr: 'francais' }, defaultLangcode: 'es' })
    try {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => {
          const { languages, defaultLangcode } = useDruxtLanguages()
          return () => h('p', JSON.stringify({ languages: languages.value, defaultLangcode: defaultLangcode.value ?? null }))
        },
      }))
      expect(JSON.parse(wrapper.text())).toEqual({
        languages: [{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'spanish' }, { langcode: 'fr', prefix: 'francais' }],
        defaultLangcode: 'es',
      })
    } finally {
      Object.assign(options, before)
    }
  })

  // Auto-imported, as useDruxtClient() and its siblings are: test/nuxt/components/DruxtTestLanguages.vue imports nothing.
  it('is auto-imported, and gives no default language when the build marked none and every language is prefixed', async () => {
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: 'en' }, { langcode: 'es', prefix: 'es' }]
    const wrapper = await mountSuspended(DruxtTestLanguages)
    expect(JSON.parse(wrapper.text())).toEqual({ languages: [{ langcode: 'en', prefix: 'en' }, { langcode: 'es', prefix: 'es' }], defaultLangcode: null })
  })
})
