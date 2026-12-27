import { getCurrentInstance, onServerPrefetch, reactive, toRaw } from 'vue'
import type { ComponentInternalInstance, ComponentOptionsMixin } from 'vue'
import { useHead, useNuxtApp, useRoute } from '#imports'
import { warnRemoved } from './warn'

/** Nuxt 2's `$fetchState`. */
export interface LegacyFetchState { pending: boolean, error: unknown, timestamp: number }

/** A component's `fetch()`: its payload key, its `$fetchState`, and the function that runs it. */
interface Fetching { key: string, state: LegacyFetchState, run: () => Promise<void> }

const fetching = new WeakMap<ComponentInternalInstance, Fetching>()

/**
 * Gets a component's `$fetchState`.
 *
 * A component that defines `fetch()` gets its own state. Any other component gets a state whose `pending` follows a
 * mixin's loading.
 *
 * In 1.x the schema mixin and the router entity mixin defined `fetch()` themselves. So a component on one of them
 * read `$fetchState.pending` without a `fetch()` of its own.
 *
 * @param instance - The component's instance.
 * @param pending - Tells whether the mixin is loading.
 * @returns The fetch state.
 */
export const legacyFetchState = (instance: ComponentInternalInstance, pending: () => boolean): LegacyFetchState => fetching.get(instance)?.state || { pending: pending(), error: null, timestamp: 0 }

/**
 * How many components with a `fetch()` each app has created.
 *
 * The count keys each component by its place in creation order, as Nuxt 2 keyed them.
 */
const counters = new WeakMap<object, number>()

/** The prefix of a `fetch()` entry's key in the payload. */
const PAYLOAD = 'druxt:compat:fetch:'

type Host = Record<string, unknown> & { $: ComponentInternalInstance, $options: Record<string, unknown>, $data: Record<string, unknown> }

/** Copies the component's own data, without its reactivity, as Nuxt 2 serialized it after `fetch()`. */
const snapshot = (vm: Host): Record<string, unknown> => ({ ...toRaw(vm.$data) })

/** Writes the payload's data back into the component's data. A key the component does not declare is skipped. */
const restore = (vm: Host, data: Record<string, unknown>): void => {
  for (const [key, value] of Object.entries(data)) if (key in vm.$data) vm.$data[key] = value
}

/**
 * Translates a Nuxt 2 head object for Unhead.
 *
 * Each item's `hid` becomes its `key`, in the `meta`, `link`, `script`, `style` and `noscript` lists.
 */
const translateHead = (head: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = { ...head }
  for (const list of ['meta', 'link', 'script', 'style', 'noscript']) {
    const items = head[list]
    if (Array.isArray(items)) out[list] = items.map((item: Record<string, unknown>) => {
      const { hid, ...rest } = item
      return hid === undefined ? rest : { key: hid, ...rest }
    })
  }
  return out
}

interface Renderable { ssrRender?: unknown, render?: unknown, extends?: Renderable, mixins?: Renderable[] }

/** Finds the first `ssrRender` in a component, in its `extends` chain or in its mixins. */
const findSsrRender = (component: Renderable): unknown => {
  if (component.ssrRender) return component.ssrRender
  for (const parent of [component.extends, ...(component.mixins || [])]) {
    const found = parent && findSsrRender(parent)
    if (found) return found
  }
  return undefined
}

/**
 * Gives a component that only `extends` another the parent's template, on the server.
 *
 * Vue 2 rendered such a component with the parent's template. Vue 3's server renderer reads `ssrRender` from the
 * component itself. A 1.x theme file, such as a `Card.vue` with `extends: CardCommon`, has none, so it would render
 * nothing on the server. The parent's `ssrRender` is set on the component, once.
 *
 * A component that extends a parent with a template, and renders from its own `setup()`, cannot be told apart. It
 * gets the parent's template on the server too.
 */
const inheritSsrRender = (component: Renderable): void => {
  // A `setup()` is not checked. On the server every single-file component has one, because Nuxt wraps it for the
  // SSR context.
  if (component.ssrRender || component.render) return
  const inherited = findSsrRender(component)
  if (inherited) component.ssrRender = inherited
}

/**
 * Nuxt 2's `fetch()` and `head()` component options. The plugin applies it to every component, as a global mixin.
 *
 * `fetch()`:
 *
 * - It runs on the server before the render, and its data is sent in the payload, as Nuxt 2's was.
 * - The client restores that data at hydration, and runs `fetch()` only on a later navigation.
 * - `fetchOnServer: false` runs it on the client only.
 * - `fetchKey` names the payload entry. Without it, the component's place in creation order does.
 * - `this.$fetch()` runs it again.
 * - `this.$fetchState` holds `pending`, `error` and `timestamp`.
 *
 * `head()` becomes `useHead()`, with each item's `hid` as its `key`.
 *
 * On the server, a component that only `extends` another renders with the parent's template, as Vue 2 did.
 */
export const legacyOptionsMixin: ComponentOptionsMixin = {
  computed: {
    $fetchState(this: Host): LegacyFetchState | undefined {
      return fetching.get(this.$)?.state
    },
  },
  methods: {
    $fetch(this: Host): Promise<void> {
      return fetching.get(this.$)?.run() ?? Promise.resolve()
    },
  },
  beforeCreate() {
    const instance = getCurrentInstance()!
    if (import.meta.server) inheritSsrRender(instance.type as Renderable)
    const vm = instance.proxy as unknown as Host
    const options = vm.$options as { fetch?: (this: Host) => unknown, fetchOnServer?: boolean | (() => boolean), fetchKey?: string | ((base: string) => string), head?: unknown, name?: string }
    if (typeof options.fetch !== 'function') return

    const name = options.name || (instance.type as { __name?: string }).__name || 'a component'
    warnRemoved('fetchOption', name)

    // The payload key is the `fetchKey` option. Without one, it is the route and the component's place in creation
    // order. A `fetchKey` function is given that default.
    const nuxtApp = useNuxtApp()
    const route = useRoute()
    const count = counters.get(nuxtApp) || 0
    counters.set(nuxtApp, count + 1)
    const base = `${route.fullPath}:${count}`
    const key = PAYLOAD + (typeof options.fetchKey === 'function' ? options.fetchKey(base) : options.fetchKey || base)

    const state = reactive<LegacyFetchState>({ pending: true, error: null, timestamp: Date.now() })
    const run = async (): Promise<void> => {
      state.pending = true
      state.error = null
      try {
        await options.fetch!.call(vm)
      } catch (error) {
        state.error = error
      } finally {
        state.pending = false
        state.timestamp = Date.now()
      }
    }
    fetching.set(instance, { key, state, run })

    // On the server, `fetch()` runs before the render, and the component's data goes into the payload.
    const onServer = typeof options.fetchOnServer === 'function' ? options.fetchOnServer() : options.fetchOnServer !== false
    if (import.meta.server && onServer) {
      onServerPrefetch(async () => {
        await run()
        nuxtApp.payload.data[key] = snapshot(vm)
      })
    }
  },
  created(this: Host) {
    const options = this.$options as { head?: unknown, fetchOnServer?: boolean | (() => boolean), name?: string }
    if (options.head !== undefined) {
      const name = options.name || (this.$.type as { __name?: string }).__name || 'a component'
      warnRemoved('headOption', name)
      const head = options.head
      useHead(() => translateHead((typeof head === 'function' ? head.call(this) : head) as Record<string, unknown>))
    }

    const entry = fetching.get(this.$)
    if (!entry || import.meta.server) return

    // At hydration the data comes from the payload. Otherwise `fetch()` runs in the browser.
    const nuxtApp = useNuxtApp()
    const onServer = typeof options.fetchOnServer === 'function' ? options.fetchOnServer() : options.fetchOnServer !== false
    const carried = nuxtApp.payload.data[entry.key] as Record<string, unknown> | undefined
    if (nuxtApp.isHydrating && onServer && carried) {
      restore(this, carried)
      entry.state.pending = false
      return
    }
    void entry.run()
  },
}
