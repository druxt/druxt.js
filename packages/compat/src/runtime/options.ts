import { getCurrentInstance, onServerPrefetch, reactive, toRaw } from 'vue'
import type { ComponentInternalInstance, ComponentOptionsMixin } from 'vue'
import { useHead, useNuxtApp, useRoute } from '#imports'
import { warnRemoved } from './warn'

/** Nuxt 2's `$fetchState`. */
export interface LegacyFetchState { pending: boolean, error: unknown, timestamp: number }

/** A component's `fetch()`: its `$fetchState`, and the function that runs it. */
interface Fetching { state: LegacyFetchState, run: () => Promise<void> }

const fetching = new WeakMap<ComponentInternalInstance, Fetching>()

/**
 * Gets a component's `$fetchState`.
 *
 * A component that defines `fetch()` gets its own state. Any other component gets the state of a mixin's loading.
 *
 * In 1.x the schema mixin and the router entity mixin defined `fetch()` themselves. So a component on one of them
 * read `$fetchState.pending` without a `fetch()` of its own.
 *
 * @param instance - The component's instance.
 * @param loading - Gives the state of the mixin's loading. It need only have `pending`.
 * @returns The fetch state.
 */
export const legacyFetchState = (instance: ComponentInternalInstance, loading: () => Partial<LegacyFetchState> & { pending: boolean }): LegacyFetchState => fetching.get(instance)?.state || { error: null, timestamp: 0, ...loading() }

/**
 * Runs a component's own `fetch()`, as Nuxt 2's `$fetch()` did.
 *
 * @param instance - The component's instance.
 * @returns A promise that resolves when it ends, or undefined for a component without a `fetch()`.
 */
export const legacyFetch = (instance: ComponentInternalInstance): Promise<void> | undefined => fetching.get(instance)?.run()

/**
 * How many components with a `fetch()` each app has created, in all and for each `fetchKey`.
 *
 * A count keys a component by its place in creation order, as Nuxt 2 keyed them.
 */
const counters = new WeakMap<object, Map<string | undefined, number>>()

/** Counts one more component of a name, or of every name, and gives how many came before it. */
const countOf = (app: object, name?: string): number => {
  let counts = counters.get(app)
  if (!counts) counters.set(app, counts = new Map())
  const count = counts.get(name) || 0
  counts.set(name, count + 1)
  return count
}

/** The prefix of a `fetch()` entry's key in the payload. */
const PAYLOAD = 'druxt:compat:fetch:'

/** The options of a component that Nuxt 2's `fetch()` reads. Nuxt 2 called each with the component as `this`. */
interface FetchOptions {
  fetch?: (this: Host) => unknown
  fetchOnServer?: boolean | ((this: Host) => unknown)
  fetchKey?: string | ((this: Host, getCounter: (name?: string) => number) => unknown)
  name?: string
}

type Host = Record<string, unknown> & { $: ComponentInternalInstance, $options: Record<string, unknown>, $data: Record<string, unknown> }

/** Copies the component's own data, without its reactivity, as Nuxt 2 serialized it after `fetch()`. */
const snapshot = (vm: Host): Record<string, unknown> => ({ ...toRaw(vm.$data) })

/** What Nuxt 2 sent for a `fetch()` that failed, in place of the component's data. */
interface FailedFetch { _error?: { message: string, statusCode: number } }

/** Makes the error to send from what a `fetch()` threw, as Nuxt 2 did. */
const failedFetch = (thrown: unknown): FailedFetch => {
  const { message, statusCode, status } = (typeof thrown === 'string' ? { message: thrown } : thrown || {}) as { message?: string, statusCode?: number, status?: number }
  return { _error: { message: message || String(thrown), statusCode: statusCode || status || 500 } }
}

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
 * - The client restores that data at hydration, and runs `fetch()` only on a later navigation. For a `fetch()` that
 *   failed, it restores the error.
 * - `fetchOnServer` runs it on the client only, when it is `false` or a function that returns `false`.
 * - `fetchKey` names the payload entry, and components with one name are counted. Without it, the component's place in
 *   creation order names the entry.
 * - `this.$fetch()` runs it again. A call while it runs gives the same promise.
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
      return legacyFetch(this.$) ?? Promise.resolve()
    },
  },
  beforeCreate() {
    const instance = getCurrentInstance()!
    if (import.meta.server) inheritSsrRender(instance.type as Renderable)
    const vm = instance.proxy as unknown as Host
    const options = vm.$options as FetchOptions
    if (typeof options.fetch !== 'function') return

    const name = options.name || (instance.type as { __name?: string }).__name || 'a component'
    warnRemoved('fetchOption', name)

    const state = reactive<LegacyFetchState>({ pending: true, error: null, timestamp: Date.now() })
    const load = async (): Promise<void> => {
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
    let running: Promise<void> | undefined
    const run = (): Promise<void> => running ??= load().finally(() => {
      running = undefined
    })
    fetching.set(instance, { state, run })
  },
  created(this: Host) {
    const options = this.$options as FetchOptions & { head?: unknown }
    if (options.head !== undefined) {
      const name = options.name || (this.$.type as { __name?: string }).__name || 'a component'
      warnRemoved('headOption', name)
      const head = options.head
      useHead(() => translateHead((typeof head === 'function' ? head.call(this) : head) as Record<string, unknown>))
    }

    const entry = fetching.get(this.$)
    if (!entry) return

    // Both options are read here, once the component's props and data are there, as Nuxt 2 read them.
    //
    // The payload key is the `fetchKey` option. A name that components share is counted, and a function is given the
    // counter. Without one, the key is the route and the component's place in creation order.
    const nuxtApp = useNuxtApp()
    const { fetchKey, fetchOnServer } = options
    const place = countOf(nuxtApp)
    const counter = (name = options.name || ''): number => countOf(nuxtApp, name)
    const named = typeof fetchKey === 'function' ? fetchKey.call(this, counter) : fetchKey && `${fetchKey}:${counter(fetchKey)}`
    const key = `${PAYLOAD}${named || `${useRoute().fullPath}:${place}`}`
    const onServer = (typeof fetchOnServer === 'function' ? fetchOnServer.call(this) : fetchOnServer) !== false

    // On the server, `fetch()` runs before the render, and the component's data goes into the payload.
    if (import.meta.server) {
      if (onServer) onServerPrefetch(async () => {
        await entry.run()
        nuxtApp.payload.data[key] = entry.state.error ? failedFetch(entry.state.error) : snapshot(this)
      })
      return
    }

    // At hydration the data comes from the payload. Otherwise `fetch()` runs in the browser.
    const carried = nuxtApp.payload.data[key] as (Record<string, unknown> & FailedFetch) | undefined
    if (nuxtApp.isHydrating && onServer && carried) {
      if (carried._error) entry.state.error = carried._error
      else restore(this, carried)
      entry.state.pending = false
      return
    }
    void entry.run()
  },
}
