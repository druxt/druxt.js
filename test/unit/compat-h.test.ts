import { describe, expect, it } from 'vitest'
import { defineComponent, isVNode } from 'vue'
import type { VNode } from 'vue'
import { createLegacyH, legacyCreateElement as h } from '../../packages/compat/src/runtime/h'
import { registeredAlias } from '../../packages/compat/src/runtime/component'

const node = (value: unknown): VNode => {
  expect(isVNode(value)).toBe(true)
  return value as VNode
}

describe('the 1.x createElement over Vue 3', () => {
  it('folds attrs, props and domProps into one props object, with the class, style, key and ref', () => {
    const vnode = node(h('div', { attrs: { id: 'a', 'data-x': '1' }, props: { title: 't' }, domProps: { innerHTML: '<b>x</b>' }, class: ['c'], style: { color: 'red' }, key: 'k', ref: 'r' }))
    expect(vnode.type).toBe('div')
    // Vue normalizes the class to a string and keeps the style object.
    expect(vnode.props).toMatchObject({ id: 'a', 'data-x': '1', title: 't', innerHTML: '<b>x</b>', class: 'c', style: { color: 'red' } })
    expect(vnode.key).toBe('k')
  })

  it('turns on and nativeOn into listeners, and a Druxt tag\'s value and input into the 2.x model', () => {
    const input = () => {}
    const click = () => {}
    const plain = node(h('button', { on: { click }, nativeOn: { input } }, 'Go'))
    expect(plain.props).toMatchObject({ onClick: click, onInput: input })
    const druxt = node(h('DruxtEntity', { props: { value: 'v', type: 'node--page' }, on: { input } }))
    expect(druxt.props).toMatchObject({ modelValue: 'v', type: 'node--page', 'onUpdate:modelValue': input })
    expect(druxt.props).not.toHaveProperty('value')
  })

  it('takes h(tag, children) with a string or an array, flattening and dropping falsy children', () => {
    expect(node(h('p', 'Text')).children).toBe('Text')
    const list = node(h('ul', [h('li', 'a'), false, null, [h('li', 'b')]]))
    expect((list.children as VNode[]).map((child) => child.children)).toEqual(['a', 'b'])
  })

  it('renders scopedSlots as slots and Nuxt as NuxtPage', () => {
    const slot = (props?: Record<string, unknown>) => h('span', String(props?.text))
    // A component object, as a registered name resolves to in a render.
    const vnode = node(h(defineComponent({ name: 'DruxtEntity' }), { scopedSlots: { default: slot, title: slot } }))
    const slots = vnode.children as Record<string, (props?: Record<string, unknown>) => VNode[]>
    // Vue marks the slots object with its rendering context, `_ctx`.
    expect(Object.keys(slots).filter((key) => !key.startsWith('_'))).toEqual(['default', 'title'])
    expect(node(slots.title!({ text: 'T' })[0]).children).toBe('T')
    // Unregistered here, so the name stays a string, as a native tag would.
    expect(node(h('Nuxt')).type).toBe('NuxtPage')
  })

  it('treats a Druxt component object as a Druxt tag, merges on with nativeOn, and joins the static class', () => {
    const a = () => {}
    const b = () => {}
    const vnode = node(h(defineComponent({ name: 'DruxtEntity' }), { props: { value: 'v' }, on: { input: a, click: a }, nativeOn: { click: b }, staticClass: 's', class: { c: true } }))
    expect(vnode.props).toMatchObject({ modelValue: 'v', 'onUpdate:modelValue': a, class: 's c' })
    expect(vnode.props!.onClick).toEqual([b, a])
  })

  it('treats a component imported by its 1.x path as a Druxt tag', () => {
    const input = () => {}
    const vnode = node(h(registeredAlias('DruxtEntity', {}), { props: { value: 'v' }, on: { input } }))
    expect(vnode.props).toMatchObject({ modelValue: 'v', 'onUpdate:modelValue': input })
    expect(vnode.props).not.toHaveProperty('value')
  })

  it('resolves names through the resolver it is created with', () => {
    const Own = defineComponent({ name: 'Own' })
    const own = createLegacyH((name) => (name === 'Own' ? Own : name))
    expect(node(own('Own')).type).toBe(Own)
    expect(node(own('span')).type).toBe('span')
  })
})
