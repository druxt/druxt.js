import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineAsyncComponent, defineComponent, h, ref, resolveComponent } from 'vue'
import type { Component, FunctionalComponent } from 'vue'
import { druxtModuleEmits, druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import { nest, settle } from './helpers'

// Unmounting runs Nuxt's onScopeDispose for useAsyncData, which purges the
// key's cached data; without it, tests sharing this file's one Vue app and
// mountSuspended()'s per-mount useId() reset would answer each other's keys.
enableAutoUnmount(afterEach)

const Module = defineComponent({
  name: 'DruxtTest',
  props: druxtModuleProps,
  emits: [...druxtModuleEmits],
  setup: (p) => useDruxtModule(p, { componentOptions: () => [['default']], propsData: () => ({ title: 'Hi' }) }),
})

describe('Druxt core components', () => {
  it('DruxtWrapper renders an element only for the module\'s own class', async () => {
    const plain = await mountSuspended(nest(Module), { slots: { default: (d: { title: string }) => h('span', d.title) } })
    await settle(() => expect(plain.html()).toBe('<span>Hi</span>'))
    const classed = await mountSuspended(nest(Module), { attrs: { class: 'teaser' }, slots: { default: (d: { title: string }) => h('span', d.title) } })
    await settle(() => expect(classed.html()).toBe('<div class="teaser"><span>Hi</span></div>'))
  })

  it('DruxtWrapper keeps the element for a class set on itself, even around nothing', async () => {
    const Card = defineComponent({ setup: () => () => h(resolveComponent('DruxtWrapper'), { class: 'card' }) })
    const CardModule = defineComponent({
      name: 'DruxtCardProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { componentOptions: () => [['default']] }),
    })
    const wrapper = await mountSuspended(nest(CardModule), { global: { components: { DruxtCardProbeDefault: Card } } })
    await settle(() => expect(wrapper.html()).toBe('<div class="card"></div>'))
  })

  // The precedence wrapperAttrs() documents: classes join, an id and a style the site sets replace the module's.
  it('DruxtWrapper joins the module\'s classes to the site\'s, and takes the site\'s id and style whole', async () => {
    const Owned = defineComponent({
      name: 'DruxtOwnedProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, {
        componentOptions: () => [['default']],
        slots: () => ({ default: () => h('span', 'Hi') }),
        wrapperAttrs: () => ({ id: 'own', class: 'own', style: { color: 'red' } }),
      }),
    })
    const alone = await mountSuspended(nest(Owned))
    await settle(() => expect(alone.find('div').exists()).toBe(true))
    expect(alone.find('div').attributes()).toMatchObject({ id: 'own', class: 'own', style: 'color: red;' })
    const site = await mountSuspended(nest(Owned), { attrs: { id: 'site', class: 'site', style: { margin: '0px' } } })
    await settle(() => expect(site.find('div').exists()).toBe(true))
    expect(site.find('div').attributes()).toMatchObject({ id: 'site', class: 'own site', style: 'margin: 0px;' })
    // Set on the module and on the site's DruxtWrapper, the module's wins.
    const Card = defineComponent({ setup: () => () => h(resolveComponent('DruxtWrapper'), { id: 'card', class: 'card', style: { padding: '1px' } }, () => h('span', 'Hi')) })
    const both = await mountSuspended(nest(Module), { attrs: { id: 'module', class: 'module', style: { margin: '0px' } }, global: { components: { DruxtTestDefault: Card } } })
    await settle(() => expect(both.find('div').exists()).toBe(true))
    expect(both.find('div').attributes()).toMatchObject({ id: 'module', class: 'card module', style: 'margin: 0px;' })
  })

  // A wrapper with no root of its own has no element to take a listener, so the module's element takes it.
  it('gives the element around a rootless wrapper the site\'s listeners, once', async () => {
    const Rootless = defineComponent({ druxtRootless: true, setup: () => () => [h('span', 'one'), h('span', 'two')] } as never)
    const onClick = vi.fn()
    const alone = await mountSuspended(nest(Module), { attrs: { class: 'hero', onClick }, global: { components: { DruxtTestDefault: Rootless } } })
    await settle(() => expect(alone.find('.hero').exists()).toBe(true))
    await alone.find('.hero').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
    // With an element of the module's own, from the `wrapper` prop, the listener is still heard once.
    const onInner = vi.fn()
    const framed = await mountSuspended(nest(Module), { props: { wrapper: { component: 'section' } }, attrs: { class: 'hero', onClick: onInner }, global: { components: { DruxtTestDefault: Rootless } } })
    await settle(() => expect(framed.find('span').exists()).toBe(true))
    await framed.find('span').trigger('click')
    expect(onInner).toHaveBeenCalledTimes(1)
  })

  // 1.x's `.native` listener was on the div it always rendered. Vue 3 has only the plain listener.
  it('gives the default output\'s element the site\'s listeners, once, and its slot none of them', async () => {
    const onClick = vi.fn()
    // A slot that binds what it is given to its own content, as a 1.x slot could.
    const slots = { default: (d: Record<string, unknown>) => h('button', Object.fromEntries(Object.entries(d).filter(([key]) => /^on[A-Z]/.test(key) || key === 'aria-label')), 'Hi') }
    const classed = await mountSuspended(nest(Module), { attrs: { 'class': 'region', 'aria-label': 'Region', onClick }, slots })
    await settle(() => expect(classed.find('.region button').attributes('aria-label')).toBe('Region'))
    await classed.find('button').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
    // A listener alone gives the module its element, around content.
    const onAlone = vi.fn()
    const alone = await mountSuspended(nest(Module), { attrs: { onClick: onAlone }, slots: { default: () => h('span', 'Hi') } })
    await settle(() => expect(alone.html()).toBe('<div><span>Hi</span></div>'))
    await alone.find('span').trigger('click')
    expect(onAlone).toHaveBeenCalledTimes(1)
    // With an element of the module's own, from the `wrapper` prop, the listener is that element's.
    const onFramed = vi.fn()
    const framed = await mountSuspended(nest(Module), { props: { wrapper: { component: 'section' } }, attrs: { class: 'region', onClick: onFramed }, slots })
    await settle(() => expect(framed.find('section.region button').exists()).toBe(true))
    await framed.find('button').trigger('click')
    expect(onFramed).toHaveBeenCalledTimes(1)
  })

  // The site's wrapper has the module's listeners on its own root. A DruxtWrapper inside it takes none.
  it('leaves the listeners to a site wrapper\'s root, with a DruxtWrapper inside it', async () => {
    for (const Card of [
      defineComponent({ setup: () => () => h('section', [h(resolveComponent('DruxtWrapper'), { class: 'card' }, () => h('span', 'Hi'))]) }),
      defineComponent({ setup: () => () => h(resolveComponent('DruxtWrapper'), { class: 'card' }, () => h('span', 'Hi')) }),
    ]) {
      const onClick = vi.fn()
      const wrapper = await mountSuspended(nest(Module), { attrs: { onClick }, global: { components: { DruxtTestDefault: Card } } })
      await settle(() => expect(wrapper.find('.card span').exists()).toBe(true))
      await wrapper.find('span').trigger('click')
      expect(onClick).toHaveBeenCalledTimes(1)
      wrapper.unmount()
    }
  })

  // 1.x put a module's attributes on the root of the site's wrapper alone. A DruxtWrapper in there has its own.
  it('leaves the module\'s attributes to a site wrapper\'s root, with a DruxtWrapper inside it', async () => {
    const Inner = () => h(resolveComponent('DruxtWrapper'), { id: 'inner', class: 'card', style: { padding: '1px' } }, () => h('span', 'Hi'))
    const Card = defineComponent({ setup: () => () => h('section', [Inner()]) })
    const attrs = { 'id': 'site', 'class': 'hero', 'style': { margin: '0px' }, 'aria-label': 'Card', 'data-test': 'passed' }
    const wrapper = await mountSuspended(nest(Module), { attrs, global: { components: { DruxtTestDefault: Card } } })
    await settle(() => expect(wrapper.find('.card span').exists()).toBe(true))
    expect(wrapper.find('section').attributes()).toEqual({ 'id': 'site', 'class': 'hero', 'style': 'margin: 0px;', 'aria-label': 'Card', 'data-test': 'passed' })
    expect(wrapper.find('.card').attributes()).toEqual({ id: 'inner', class: 'card', style: 'padding: 1px;' })
    // With nothing of its own to put on one, it renders no element.
    const Bare = defineComponent({ setup: () => () => h('section', [h(resolveComponent('DruxtWrapper'), () => h('span', 'Hi'))]) })
    const bare = await mountSuspended(nest(Module), { attrs: { id: 'site', class: 'hero' }, global: { components: { DruxtTestDefault: Bare } } })
    await settle(() => expect(bare.find('span').exists()).toBe(true))
    expect(bare.html().replace(/\n\s*/g, '')).toBe('<section id="site" class="hero"><span>Hi</span></section>')
  })

  // The element is the module's root, whatever style the wrapper in it happens to share with it.
  it('keeps a DruxtWrapper\'s own style in an element of the module\'s own, when it holds the module\'s style too', async () => {
    const Card = defineComponent({ setup: () => () => h(resolveComponent('DruxtWrapper'), { class: 'card', style: { color: 'red', padding: '1px' } }, () => h('span', 'Hi')) })
    for (const option of [{ component: 'section' }, { class: 'frame' }]) {
      const wrapper = await mountSuspended(nest(Module), { props: { wrapper: option }, attrs: { id: 'site', style: { color: 'red' } }, global: { components: { DruxtTestDefault: Card } } })
      await settle(() => expect(wrapper.find('.card span').exists()).toBe(true))
      expect(wrapper.find('#site').attributes('style')).toBe('color: red;')
      expect(wrapper.find('.card').attributes('style')).toBe('color: red; padding: 1px;')
      wrapper.unmount()
    }
  })

  // An empty style sets nothing, on a module as on any component.
  it('keeps a DruxtWrapper\'s own style when the style set on the module is empty', async () => {
    const Inner = () => h(resolveComponent('DruxtWrapper'), { class: 'card', style: { padding: '1px' } }, () => h('span', 'Hi'))
    for (const Card of [defineComponent({ setup: () => Inner }), defineComponent({ setup: () => () => h('section', [Inner()]) })]) {
      const wrapper = await mountSuspended(nest(Module), { attrs: { style: {} }, global: { components: { DruxtTestDefault: Card } } })
      await settle(() => expect(wrapper.find('.card span').exists()).toBe(true))
      expect(wrapper.find('.card').attributes('style')).toBe('padding: 1px;')
      wrapper.unmount()
    }
  })

  it('leaves the module\'s attributes to the element around a rootless wrapper, with a DruxtWrapper inside it', async () => {
    const Rootless = defineComponent({ druxtRootless: true, setup: () => () => [h('h2', 'Title'), h(resolveComponent('DruxtWrapper'), { class: 'card' }, () => h('span', 'Hi'))] } as never)
    const wrapper = await mountSuspended(nest(Module), { attrs: { 'id': 'site', 'class': 'hero', 'aria-label': 'Card' }, global: { components: { DruxtTestDefault: Rootless } } })
    await settle(() => expect(wrapper.find('.card span').exists()).toBe(true))
    expect(wrapper.find('#site').attributes()).toEqual({ 'id': 'site', 'class': 'hero', 'aria-label': 'Card' })
    expect(wrapper.find('.card').attributes()).toEqual({ class: 'card' })
  })

  // A `<script setup>` module renders its contract as a component, which Vue gives fewer attributes by default.
  it('puts the module\'s attributes on the root, when the module renders its contract as a component', async () => {
    const Setup = defineComponent({
      name: 'DruxtSetupProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (props) => {
        const Contract = useDruxtModule(props, { componentOptions: () => [['default']], slots: () => ({ default: () => h('span', 'Hi') }) })
        return () => h(Contract as Component)
      },
    })
    const attrs = { 'id': 'site', 'class': 'hero', 'aria-label': 'Card' }
    const Card = defineComponent({ setup: () => () => h('section', [h(resolveComponent('DruxtWrapper'), { class: 'card' }, () => h('span', 'Hi'))]) })
    for (const components of [{}, { DruxtSetupProbeDefault: Card }] as Array<Record<string, Component>>) {
      const wrapper = await mountSuspended(nest(Setup), { attrs, global: { components } })
      await settle(() => expect(wrapper.find('span').exists()).toBe(true))
      expect(wrapper.find('.hero').attributes()).toEqual(attrs)
      expect(wrapper.findAll('#site')).toHaveLength(1)
      wrapper.unmount()
    }
  })

  // A form's `submit` is a listener of the module's own.
  it('keeps the module\'s own listener beside the site\'s for the same event', async () => {
    const own = vi.fn()
    const site = vi.fn()
    const Listening = defineComponent({
      name: 'DruxtListeningProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, {
        componentOptions: () => [['default']],
        slots: () => ({ default: () => h('span', 'Hi') }),
        wrapperAttrs: () => ({ class: 'own', onClick: own }),
      }),
    })
    const wrapper = await mountSuspended(nest(Listening), { attrs: { onClick: site } })
    await settle(() => expect(wrapper.find('.own span').exists()).toBe(true))
    await wrapper.find('span').trigger('click')
    expect([own.mock.calls.length, site.mock.calls.length]).toEqual([1, 1])
  })

  // `false` and an empty string are values: `aria-expanded="false"` says the thing is closed, and a bare attribute
  // such as `data-nosnippet` is written with no value.
  it('keeps an attribute the site set to false or to an empty string, on the element around a rootless wrapper', async () => {
    const Rootless = defineComponent({ druxtRootless: true, setup: () => () => [h('span', 'one'), h('span', 'two')] } as never)
    const wrapper = await mountSuspended(nest(Module), { attrs: { 'class': 'hero', 'aria-expanded': false, 'data-nosnippet': '', 'aria-label': 'Menu', 'title': undefined }, global: { components: { DruxtTestDefault: Rootless } } })
    await settle(() => expect(wrapper.find('.hero').exists()).toBe(true))
    expect(wrapper.find('.hero').attributes()).toMatchObject({ 'aria-expanded': 'false', 'data-nosnippet': '', 'aria-label': 'Menu' })
    expect(wrapper.find('.hero').attributes()).not.toHaveProperty('title')
  })

  // As in 1.x, every attribute the site sets on a module is on the module's root once, whatever the slot does.
  it('puts every attribute the site sets on the module on the default output\'s element, once', async () => {
    const slots = { default: (d: { title: string }) => h('span', d.title) }
    const labelled = await mountSuspended(nest(Module), { attrs: { 'data-test': 'passed', 'aria-label': 'Region' }, slots })
    await settle(() => expect(labelled.find('span').exists()).toBe(true))
    expect(labelled.html()).toBe('<div data-test="passed" aria-label="Region"><span>Hi</span></div>')
    const all = await mountSuspended(nest(Module), { attrs: { 'id': 'region', 'data-test': 'passed', 'aria-label': 'Region' }, slots })
    await settle(() => expect(all.find('span').exists()).toBe(true))
    expect(all.html()).toBe('<div id="region" data-test="passed" aria-label="Region"><span>Hi</span></div>')
  })

  // With the `wrapper` prop the module has an element of its own, and the site's attributes are that element's. An
  // id is on one element, and so is a class.
  it('puts the site\'s id and class on the module\'s own element alone, when the wrapper prop gives it one', async () => {
    const Rootless = defineComponent({ druxtRootless: true, setup: () => () => [h('span', 'one'), h('span', 'two')] } as never)
    for (const components of [{}, { DruxtTestDefault: Rootless }] as Array<Record<string, typeof Rootless>>) {
      const wrapper = await mountSuspended(nest(Module), {
        props: { wrapper: { component: 'section' } },
        attrs: { id: 'site', class: 'hero', role: 'region' },
        slots: { default: () => h('span', 'Hi') },
        global: { components },
      })
      await settle(() => expect(wrapper.find('span').exists()).toBe(true))
      expect(wrapper.findAll('#site').map((found) => found.element.tagName)).toEqual(['SECTION'])
      expect(wrapper.findAll('.hero')).toHaveLength(1)
      expect(wrapper.findAll('[role="region"]')).toHaveLength(1)
    }
  })

  it('<Druxt> renders a module by name, with modelValue only', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(resolveComponent('Druxt'), { module: 'test', modelValue: 'm' }) }), {
      global: { components: { DruxtTest: Module, DruxtTestDefault: defineComponent({ props: { modelValue: String }, setup: (p) => () => h('p', p.modelValue) }) } },
    })
    await settle()
    expect(wrapper.text()).toBe('m')
  })

  // A page builder hands `wrapper` straight from its data, where no wrapper is `null`. 1.x read that as none.
  it('<Druxt> renders its module alone for a wrapper of null, as for none', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(resolveComponent('Druxt'), { module: 'test', modelValue: 'm', wrapper: null }) }), {
      global: { components: { DruxtTest: Module, DruxtTestDefault: defineComponent({ props: { modelValue: String }, setup: (p) => () => h('p', p.modelValue) }) } },
    })
    await settle()
    expect(wrapper.html()).toContain('<p>m</p>')
  })

  // Vue reads `''` as `true` for a prop that lists Boolean before String.
  it('<Druxt> hands a module an empty string as its model, never true', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(resolveComponent('Druxt'), { module: 'test', modelValue: '' }) }), {
      global: { components: { DruxtTest: Module, DruxtTestDefault: defineComponent({ props: { modelValue: { type: null, default: undefined } }, setup: (p) => () => h('p', JSON.stringify(p.modelValue)) }) } },
    })
    await settle()
    expect(wrapper.text()).toBe('""')
  })

  // <Druxt> hands its attributes to the module itself, so the element around the module gets none of them: an id
  // appears once, and a click reaches its listener once.
  it('<Druxt> puts its attributes on the module only, not on the element around it', async () => {
    const onClick = vi.fn()
    const AttrsProbeModule = defineComponent({
      name: 'DruxtAttrsProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { componentOptions: () => [['default']] }),
    })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(resolveComponent('Druxt'), { module: 'attrs-probe', wrapper: { component: 'section' }, id: 'one', class: 'mine', onClick }),
    }), { global: { components: { DruxtAttrsProbe: AttrsProbeModule, DruxtAttrsProbeDefault: defineComponent({ setup: () => () => h('p', 'Hi') }) } } })
    await settle(() => expect(wrapper.find('p').exists()).toBe(true))
    expect(wrapper.html()).toBe('<section>\n  <p id="one" class="mine">Hi</p>\n</section>')
    await wrapper.find('p').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  // A module that emits what a click tells it to. It stands in for any module: <Druxt> only passes a model through.
  const emitting = (name: string, emitted: () => unknown[]) => defineComponent({
    name,
    props: { modelValue: { type: null, default: undefined } },
    emits: ['update:modelValue'],
    setup: (_props, { emit }) => () => h('button', { onClick: () => { for (const value of emitted()) emit('update:modelValue', value) } }),
  })

  it('<Druxt> passes each update of its module up, in order, though two come in one tick or repeat one object', async () => {
    const heard: unknown[] = []
    // As a 1.x wrapper did: the model is edited in place and emitted again.
    const edited = { count: 0 }
    let next: unknown[] = []
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(resolveComponent('Druxt'), { 'module': 'emit-probe', 'onUpdate:modelValue': (value: unknown) => { heard.push(value) } }),
    }), { global: { components: { DruxtEmitProbe: emitting('DruxtEmitProbe', () => next) } } })
    next = ['B', 'C']
    await wrapper.find('button').trigger('click')
    expect(heard).toEqual(['B', 'C'])

    heard.length = 0
    for (let click = 0; click < 3; click++) {
      edited.count += 1
      next = [edited]
      await wrapper.find('button').trigger('click')
    }
    expect(heard).toHaveLength(3)
    expect(heard.every((value) => value === edited)).toBe(true)
  })

  // With no model bound, the module keeps reading for itself: a value handed back would tell it to skip its request.
  it('<Druxt> hands its module no model after the module emits one, when its parent binds none', async () => {
    const heard: unknown[] = []
    const Probe = emitting('DruxtUnboundProbe', () => [{ fetched: true }])
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(resolveComponent('Druxt'), { 'module': 'unbound-probe', 'onUpdate:modelValue': (value: unknown) => { heard.push(value) } }),
    }), { global: { components: { DruxtUnboundProbe: Probe } } })
    await wrapper.find('button').trigger('click')
    await settle()
    expect(heard).toEqual([{ fetched: true }])
    expect(wrapper.findComponent(Probe).props('modelValue')).toBeUndefined()
  })

  // `inner` is the module's own `wrapper` option, and `propsData` is the module's props. 1.x let the props win.
  it('<Druxt> gives its module the wrapper option in propsData over inner, and inner when propsData has none', async () => {
    const InnerProbe = defineComponent({
      name: 'DruxtInnerProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { componentOptions: () => [['default']], slots: () => ({ default: () => h('p', 'Hi') }) }),
    })
    const render = async (props: Record<string, unknown>) => {
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(resolveComponent('Druxt'), { module: 'inner-probe', ...props })]) }), { global: { components: { DruxtInnerProbe: InnerProbe } } })
      await settle(() => expect(wrapper.find('p').exists()).toBe(true))
      return wrapper.find('main').element.innerHTML
    }
    expect(await render({})).toBe('<p>Hi</p>')
    expect(await render({ inner: { component: 'aside' } })).toBe('<aside><p>Hi</p></aside>')
    expect(await render({ inner: { component: 'aside' }, propsData: { wrapper: { component: 'section' } } })).toBe('<section><p>Hi</p></section>')
  })

  it('<Druxt> hands its default slot to the module, as the module\'s template', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(resolveComponent('Druxt'), { module: 'test' }, { default: (d: { title: string }) => h('em', d.title) }),
    }), { global: { components: { DruxtTest: Module } } })
    await settle(() => expect(wrapper.html()).toBe('<em>Hi</em>'))
  })

  // A missing id is no id: it adds no attribute and no element. An id of 0 is an id.
  it('DruxtWrapper takes a null or undefined id as no id, and keeps an id of 0', async () => {
    const around = (id: unknown) => defineComponent({ setup: () => () => h(resolveComponent('DruxtWrapper'), { id }, () => h('span', 'Hi')) })
    expect((await mountSuspended(around(null))).html()).toBe('<span>Hi</span>')
    expect((await mountSuspended(around(undefined))).html()).toBe('<span>Hi</span>')
    expect((await mountSuspended(around(0))).html()).toBe('<div id="0"><span>Hi</span></div>')
    const onModule = await mountSuspended(nest(Module), { attrs: { id: null }, slots: { default: (d: { title: string }) => h('span', d.title) } })
    await settle(() => expect(onModule.find('span').exists()).toBe(true))
    expect(onModule.html()).toBe('<span>Hi</span>')
  })

  it('declares no value prop and no input event', () => {
    expect(Object.keys(druxtModuleProps)).not.toContain('value')
    expect(druxtModuleEmits).not.toContain('input')
  })

  // The three tests below pin <Druxt>'s own contract (distinct from the
  // generic druxtModuleProps/Emits checked above, which Druxt.ts doesn't
  // use): they go red if `value` or `input` are ever restored to Druxt.ts.
  it('<Druxt>\'s own definition declares no value prop and no input emit', async () => {
    let resolved: unknown
    await mountSuspended(defineComponent({
      setup: () => {
        resolved = resolveComponent('Druxt')
        return () => h('div')
      },
    }))
    // Core registers Druxt sync, so the registry holds its definition. Were it an async wrapper, its loader gives it.
    const asyncLoader = (resolved as { __asyncLoader?: () => Promise<unknown> }).__asyncLoader
    expect(asyncLoader).toBeUndefined()
    const definition = resolved as Record<string, unknown>
    expect(Object.keys(definition.props as Record<string, unknown>)).not.toContain('value')
    expect(definition.emits as string[]).not.toContain('input')
  })

  it('ignores a bare `value` attribute: only modelValue reaches the module as its model', async () => {
    // A module of its own, named to match its own wrapper candidate: reusing
    // `Module` (named DruxtTest) would resolve test 2's DruxtTestDefault instead.
    const ValueProbeModule = defineComponent({
      name: 'DruxtValueProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { componentOptions: () => [['default']] }),
    })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(resolveComponent('Druxt'), { module: 'value-probe', value: 'v' }) }), {
      global: {
        components: {
          DruxtValueProbe: ValueProbeModule,
          DruxtValueProbeDefault: defineComponent({ props: { modelValue: String }, setup: (p) => () => h('p', p.modelValue === undefined ? 'no-model' : p.modelValue) }),
        },
      },
    })
    await settle()
    await vi.waitFor(() => expect(wrapper.text()).toBe('no-model'))
  })

  it('emits update:modelValue only, never input, when the wrapper updates the model', async () => {
    const onUpdateModelValue = vi.fn()
    const onInput = vi.fn()
    const EmitProbeModule = defineComponent({
      name: 'DruxtEmitProbe',
      props: druxtModuleProps,
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { componentOptions: () => [['default']] }),
    })
    const Wrapper = defineComponent({
      props: { modelValue: { type: String, default: '' } },
      emits: ['update:modelValue'],
      setup: (p, { emit }) => () => h('button', { onClick: () => emit('update:modelValue', 'changed') }, p.modelValue),
    })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(resolveComponent('Druxt'), { module: 'emit-probe', modelValue: 'start', 'onUpdate:modelValue': onUpdateModelValue, onInput }),
    }), {
      global: { components: { DruxtEmitProbe: EmitProbeModule, DruxtEmitProbeDefault: Wrapper } },
    })
    await settle()
    await vi.waitFor(() => expect(wrapper.find('button').exists()).toBe(true))
    await wrapper.find('button').trigger('click')
    expect(onUpdateModelValue).toHaveBeenCalledWith('changed')
    expect(onInput).not.toHaveBeenCalled()
  })
})

// A module with nothing to render, such as an empty menu or a silent block, says so from its data: it renders no
// wrapper and no element, whatever the site bound.
describe('an empty module root', () => {
  afterEach(() => vi.restoreAllMocks())

  /** A module with a root of its own, from wrapperAttrs, empty while `empty` says so. */
  const rooted = (name: string, empty: () => boolean, extra: Record<string, unknown> = {}) => defineComponent({
    name,
    props: druxtModuleProps,
    emits: [...druxtModuleEmits],
    setup: (p) => useDruxtModule(p, {
      componentOptions: () => [['default']],
      propsData: () => ({ title: 'Hi' }),
      wrapperAttrs: () => ({ class: 'druxt-root-probe' }),
      empty,
      ...extra,
    }),
  })

  /** What Vue warned about. */
  const vueWarnings = (warn: { mock: { calls: unknown[][] } }) => warn.mock.calls.map((call) => String(call[0])).filter((message) => message.includes('[Vue warn]'))
  /** Whether markup holds nothing but comments: what is left once each is cut out is white space. */
  const onlyComments = (html: string): boolean => {
    let rest = html
    for (let start = rest.indexOf('<!--'); start !== -1; start = rest.indexOf('<!--')) {
      const end = rest.indexOf('-->', start + 4)
      if (end === -1) return false
      rest = rest.slice(0, start) + rest.slice(end + 3)
    }
    return rest.trim() === ''
  }

  it('leaves no element and no warning, and renders no wrapper, while the hook says the module is empty', async () => {
    const warn = vi.spyOn(console, 'warn')
    const render = vi.fn(() => h('p', 'wrapper'))
    const wrapper = await mountSuspended(nest(rooted('DruxtEmptyWrapperProbe', () => true)), {
      global: { components: { DruxtEmptyWrapperProbeDefault: defineComponent({ setup: () => render }) } },
    })
    await settle()
    expect(onlyComments(wrapper.html())).toBe(true)
    expect(render).not.toHaveBeenCalled()
    expect(vueWarnings(warn)).toEqual([])
  })

  it.each([
    ['a class', { attrs: { class: 'hero' } }],
    ['an id and a style', { attrs: { id: 'top', style: 'color: red' } }],
    ['a wrapper option', { props: { wrapper: { component: 'section', class: 'hero' } } }],
  ])('leaves no element for %s the site set on an empty module', async (_, options) => {
    const warn = vi.spyOn(console, 'warn')
    const wrapper = await mountSuspended(nest(rooted('DruxtSilentSiteProbe', () => true, { wrapperTag: 'nav', slots: () => ({ default: () => h('p', 'content') }) })), options)
    await settle()
    expect(onlyComments(wrapper.html())).toBe(true)
    expect(vueWarnings(warn)).toEqual([])
  })

  it('follows the data the hook reads', async () => {
    const empty = ref(true)
    const wrapper = await mountSuspended(nest(rooted('DruxtToggleEmptyProbe', () => empty.value, { slots: () => ({ default: () => h('p', 'line') }) })))
    await settle()
    expect(onlyComments(wrapper.html())).toBe(true)
    empty.value = false
    await settle(() => expect(wrapper.html()).toBe('<div class="druxt-root-probe">\n  <p>line</p>\n</div>'))
    empty.value = true
    await settle(() => expect(onlyComments(wrapper.html())).toBe(true))
  })

  // One render function, as a functional and as a stateful wrapper, each registered sync and async: the markup is the
  // same, so it never depends on how a wrapper is written or registered.
  it('renders the same markup for a functional and a stateful wrapper, registered sync or async', async () => {
    const warn = vi.spyOn(console, 'warn')
    const render = (props: { title?: string }) => h('section', props.title)
    const functional: FunctionalComponent<{ title?: string }> = (props) => render(props)
    functional.props = ['title']
    const stateful = defineComponent({ props: { title: { type: String, default: undefined } }, setup: (p) => () => render(p) })
    const registrations: Record<string, Component> = {
      'functional, sync': functional as Component,
      'stateful, sync': stateful,
      'functional, async': defineAsyncComponent(async () => functional as Component),
      'stateful, async': defineAsyncComponent(async () => stateful),
    }
    const markup: Record<string, string> = {}
    for (const [label, component] of Object.entries(registrations)) {
      const wrapper = await mountSuspended(nest(rooted('DruxtRegistrationProbe', () => false)), {
        attrs: { class: 'hero' },
        global: { components: { DruxtRegistrationProbeDefault: component } },
      })
      await settle(() => expect(wrapper.find('section').exists()).toBe(true))
      markup[label] = wrapper.html()
      wrapper.unmount()
    }
    expect(new Set(Object.values(markup)).size).toBe(1)
    expect(markup['functional, sync']).toBe('<section class="druxt-root-probe hero">Hi</section>')
    expect(vueWarnings(warn)).toEqual([])
  })
})
