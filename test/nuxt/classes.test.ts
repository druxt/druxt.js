import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { clearNuxtData, useNuxtApp, useState } from '#imports'
import anchors from '#build/druxt/anchors.mjs'
import { defineDruxtClasses } from '@druxt/core/runtime'
import type { DruxtClassContext } from '@druxt/core/classes'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, individual, PAGE_UUID, requested, umamiPageNode, USER_UUID, userResource } from '../unit/fake-drupal'
import { settle } from './helpers'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

enableAutoUnmount(afterEach)

// The page's full display: the body with its label above, and the author as a list of labels, inline.
const full = {
  ...pageView,
  id: 'node--page--full--view',
  config: { ...pageView.config, mode: 'full' },
  fields: [
    { ...pageView.fields[0], label: { text: 'Body', position: 'above' } },
    { ...pageView.fields[0], id: 'uid', type: 'entity_reference_label', cardinality: -1, label: { text: 'Author', position: 'inline' }, settings: { config: {}, display: { link: false } } },
  ],
} as unknown as Schema

const Page = defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID, mode: 'full' })]) })

// The body of the same page, standalone, and a field the display does not show.
const Standalone = (field: string) => defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field, mode: 'full' })]) })

const policy = (value: unknown) => {
  useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = value === undefined ? {} : { classes: value }
}

// The fake Drupal each test reads from.
let backend: ReturnType<typeof drupal>

// The hook this file registers once, as a plugin would, and what it does in the test that runs.
let rewrite: ((classes: string[], ctx: DruxtClassContext) => string[]) | undefined

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
  useNuxtApp().runWithContext(() => defineDruxtClasses((classes, ctx) => (rewrite ? rewrite(classes, ctx) : classes)))
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    if (id === 'node--page--full--view') return full
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  backend = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
  })
  vi.stubGlobal('fetch', backend.fetch)
})

afterEach(() => {
  policy(undefined)
  rewrite = undefined
  vi.restoreAllMocks()
})

/** The page, once its entity and the author's label have loaded. */
const page = async () => {
  const wrapper = await mountSuspended(Page)
  await settle(() => expect(wrapper.text()).toContain('Druxt renders Drupal.'))
  await settle(() => expect(wrapper.text()).toContain('Druxt'))
  await settle(() => expect(wrapper.findAll('li').length).toBe(1))
  return wrapper
}

/** Markup without the anchors, which a production build leaves out. */
const withoutAnchors = (html: string): string => html.replace(/ data-druxt-[a-z]+="[^"]*"/g, '')

/** Runs a render with the anchors off, as a production build with no module requiring them settles them. */
const anchorsOff = async <T>(render: () => Promise<T>): Promise<T> => {
  const state = anchors as { enabled: boolean }
  state.enabled = false
  try {
    return await render()
  } finally {
    state.enabled = true
  }
}

/** Every class an HTML string's elements carry. */
const classesIn = (html: string): string[] => [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1]!.split(/\s+/).filter(Boolean))

/** Copies the test app's context to an app of its own, as field-hydration.test.ts does. */
const ownApp = (root: Component) => {
  const nuxtApp = useNuxtApp()
  const app = createSSRApp(root)
  Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
  Object.assign(app._context.components, nuxtApp.vueApp._context.components)
  app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
  ;(app as unknown as { $nuxt: unknown }).$nuxt = nuxtApp
  return app
}

/** The page rendered to HTML from the payload, as the server renders it. */
const serverRender = async (root: Component): Promise<string> => {
  const nuxtApp = useNuxtApp()
  nuxtApp.isHydrating = true
  try {
    return await renderToString(ownApp(root))
  } finally {
    nuxtApp.isHydrating = false
  }
}

/** Hydrates server HTML in the browser, from the payload, and returns Vue's hydration warnings. */
const hydrate = async (html: string, root: Component): Promise<string[]> => {
  const nuxtApp = useNuxtApp()
  const container = document.createElement('div')
  container.innerHTML = html
  document.body.appendChild(container)
  const messages: string[] = []
  const record = (...args: unknown[]) => { messages.push(args.map(String).join(' ')) }
  const spies = [vi.spyOn(console, 'warn').mockImplementation(record), vi.spyOn(console, 'error').mockImplementation(record)]
  const app = ownApp(root)
  nuxtApp.isHydrating = true
  try {
    app.mount(container)
    await settle()
  } finally {
    nuxtApp.isHydrating = false
    app.unmount()
    container.remove()
    for (const spy of spies) spy.mockRestore()
  }
  return messages.filter((message) => /hydration/i.test(message))
}

describe('druxt.classes', () => {
  it('outputs every BEM class by default', async () => {
    const classes = classesIn((await page()).html())
    for (const name of [
      'druxt-entity', 'druxt-entity--full', 'druxt-entity--node--page', 'druxt-entity__label',
      'druxt-field__label', 'druxt-field__label--above', 'druxt-field__label--field-body', 'druxt-field__label--inline',
      'druxt-field__item', 'druxt-field__item--text', 'druxt-field__item--text-default', 'druxt-field__item--field-body',
      'druxt-field__items', 'druxt-field__items--uid', 'druxt-field__item--reference-label', 'druxt-field__item--multiple',
    ]) expect(classes, name).toContain(name)
  })

  it('outputs no Druxt class with false, and keeps the markup', async () => {
    policy(false)
    const html = (await page()).find('main').element.innerHTML
    expect(classesIn(html).filter((name) => name.startsWith('druxt-'))).toEqual([])
    expect(html).toContain('<h1>About Druxt</h1>')
    // The anchors stay: development writes them, whatever the class policy.
    expect(html).toContain('<ul><li data-druxt-field="uid" data-druxt-delta="0">Druxt</li></ul>')
    expect(html).toContain('<p>Druxt renders Drupal.</p>')
  })

  it('keeps the entity\'s root with false, carrying its anchors and no class', async () => {
    policy(false)
    const root = (await page()).find('main > div')
    expect(root.attributes()).toEqual({ 'data-druxt-entity': PAGE_UUID, 'data-druxt-type': 'node--page', 'data-druxt-langcode': 'en' })
    expect(root.find('h1').text()).toBe('About Druxt')
  })

  // Structure never depends on the class policy: the root stays with no attributes, so production matches development.
  it('keeps the entity\'s root with false and the anchors off, as a bare element', async () => {
    policy(false)
    const wrapper = await page()
    const on = wrapper.find('main').element.innerHTML
    wrapper.unmount()
    const off = await anchorsOff(async () => (await page()).find('main').element.innerHTML)
    expect(off).toBe(withoutAnchors(on))
    expect(off).toMatch(/^<div><h1>About Druxt<\/h1>/)
  })

  it('keeps a standalone field\'s root with false and the anchors off, and renders nothing for a field not shown', async () => {
    policy(false)
    const body = async () => {
      const wrapper = await mountSuspended(Standalone('field_body'))
      await settle(() => expect(wrapper.text()).toContain('Druxt renders Drupal.'))
      return wrapper.find('main').element.innerHTML
    }
    const on = await body()
    expect(on).toMatch(/^<div data-druxt-entity="[^"]+" data-druxt-type="node--page" data-druxt-langcode="en" data-druxt-field="field_body"><span>Body<\/span>/)
    useDruxtStore().clearCache()
    clearNuxtData()
    backend.calls.length = 0
    const off = await anchorsOff(body)
    expect(off).toBe(withoutAnchors(on))
    // Off, the field's request reads the field alone, as a production build's does.
    expect(requested(backend.calls).filter((call) => call.includes('/node/page/'))).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}?fields%5Bnode--page%5D=field_body`])
    expect(off).toMatch(/^<div><span>Body<\/span>/)

    const hidden = await anchorsOff(async () => {
      const wrapper = await mountSuspended(Standalone('field_hidden'))
      await settle()
      return wrapper.find('main').element.innerHTML
    })
    expect(hidden).not.toContain('<div')
  })

  it('drops the modifiers the object form leaves out, and a part it turns off', async () => {
    policy({ modifiers: ['field'] })
    const classes = classesIn((await page()).html())
    expect(classes).toEqual(expect.arrayContaining(['druxt-entity', 'druxt-field__item', 'druxt-field__item--field-body', 'druxt-field__items--uid', 'druxt-field__label--above']))
    for (const name of ['druxt-entity--full', 'druxt-entity--node--page', 'druxt-field__item--text', 'druxt-field__item--text-default', 'druxt-field__item--multiple']) expect(classes).not.toContain(name)

    policy({ items: false })
    const html = (await page()).html()
    expect(classesIn(html).filter((name) => name.startsWith('druxt-field__item'))).toEqual([])
    expect(classesIn(html)).toContain('druxt-field__label--field-body')
  })

  it('rewrites the classes through a hook, the same on the server and in the browser, so the page hydrates', async () => {
    rewrite = (classes, ctx) => [...classes.filter((name) => !name.includes('--')), `is-${ctx.element}`, ...(ctx.delta === undefined ? [] : [`delta-${ctx.delta}`])]
    const first = await page()
    expect(classesIn(first.html())).toEqual(expect.arrayContaining(['is-entity', 'is-label', 'is-item', 'is-items', 'delta-0']))
    expect(classesIn(first.html())).not.toContain('druxt-entity--full')
    first.unmount()

    const server = await serverRender(Page)
    expect(classesIn(server)).toEqual(expect.arrayContaining(['druxt-field__item', 'is-item', 'delta-0']))
    expect(await hydrate(server, Page)).toEqual([])
  })

  // The control for the case above: a hook that differs between renders is caught, so the empty list there means a match.
  it('reports a hook that gives the browser other classes as a hydration mismatch', async () => {
    let calls = 0
    rewrite = (classes) => [...classes, `n-${calls++}`]
    ;(await page()).unmount()
    const server = await serverRender(Page)
    expect((await hydrate(server, Page)).length).toBeGreaterThan(0)
  })
})
