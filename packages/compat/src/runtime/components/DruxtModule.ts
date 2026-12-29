import { defineComponent, getCurrentInstance, ref, shallowRef, toRaw, watch } from 'vue'
import type { Component, ComponentInternalInstance, ComponentPublicInstance, ComputedRef, Ref, ShallowRef, VNode } from 'vue'
import { useRoute } from '#imports'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { DRUXT_MODULE, druxtModuleEmits, druxtModuleProps, getModuleComponents, useDruxtModule, useDruxtPageLangcode } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract, DruxtModuleProps } from '@druxt/core/runtime'
import { flushGeneration } from '@druxt/core/store'
import type { DruxtSlots } from '@druxt/core/types'
import { createLegacyH } from '../h'
import type { LegacyCreateElement, LegacyDruxtOptions } from '../types'
import { readWrapperData } from '../utils/wrapper'
import type { LegacyWrapperData } from '../utils/wrapper'

/**
 * What a fetch resolved, as 1.x kept it in `this.component`.
 *
 * It is plain data, and is sent in the payload. A hydrating page then has it without a fetch.
 */
interface Resolved {
  /** The wrapper's name. `DruxtWrapper` when no candidate is registered, or the module resolves none. */
  is: string
  /** The names of the wrapper candidates, most specific first. */
  options: string[]
  /** The module's settings, from the wrapper's `druxt` settings. */
  settings: Record<string, unknown>
  /** The names of the module's slots. */
  slots: string[]
  /** The names of the props the wrapper declares. */
  props: string[]
}

/**
 * What an instance's `useDruxtModule()` call produced.
 *
 * The call is made in `beforeCreate`. The options that the instance inherits read its results from here.
 */
interface Held {
  /** The render function `useDruxtModule()` returned. */
  render: () => VNode

  /** The current route. */
  route: RouteLocationNormalizedLoaded

  /** The page's language: the route's langcode, or the language served at its URL. */
  page: ComputedRef<string | undefined>

  /** The module context `useDruxtModule()` provided. */
  ctx: DruxtModuleContext

  /** The 1.x `h` for this module. Its names resolve against the module's own components, not the wrapper's. */
  h: LegacyCreateElement

  /** Resolves in `created()`. The pipeline starts in `beforeCreate`, before `data()` has run, so it waits for this. */
  ready: Promise<void>

  /** Resolves `ready`. */
  created: () => void

  /**
   * Whether `created()` has run.
   *
   * It is reactive. Core's `propsData` computed reads the instance before `data()` has run, and this makes it run
   * again after.
   */
  isCreated: Ref<boolean>

  /**
   * The module's `data()` after `fetchData`, with the model when `fetchData` set it.
   *
   * It is carried in the payload, so a hydrating page restores it without a fetch.
   */
  legacy: ShallowRef<Record<string, unknown> | undefined>

  /** The model that this instance's `fetchData` set last, and the one it replaced. */
  fetchedModel?: { value: unknown, before: unknown }

  /** An error that `this.error()` recorded. The hook it was recorded in throws it. */
  errored?: unknown

  /** The key `druxt.stored` gave as the newest fetch started. An answer is for the module while the key is the same. */
  fetchKey?: unknown

  /** Whether `isFetchCurrent()` refused an answer during the newest fetch. The module then fetches again. */
  staleAnswer: boolean

  /** Whether the store lost what the module shows during the newest fetch. The module then fetches again. */
  flushed: boolean

  /** The Druxt store's flush generation as the newest fetch started. Another one as it ends means a flush overtook it. */
  generation: number

  /** Whether the model is being set to the parent's own `value`. No `input` is emitted for it, as in 1.x. */
  quiet: boolean

  /** The wrapper and the candidates of the newest fetch. Core asks for the candidates only when it resolves one. */
  run: Pick<Resolved, 'is' | 'options'>

  /** What the newest fetch resolved. It is carried in the payload, beside `legacy`. */
  resolved: ShallowRef<Resolved | undefined>

  /** A component by its registered name, from the module's own components or the app's. */
  registered: (name: string) => Component | undefined
}

const held = new WeakMap<ComponentInternalInstance, Held>()

/**
 * The base component's own data keys. They are left out of the payload, because each instance builds its own. A model
 * that `fetchData` set is added to it.
 */
const OWN_DATA = new Set(['model', 'fetchState', 'component'])

/** The 1.x `this.component`: the wrapper that resolved, its candidates and settings, and what it is given. */
interface LegacyComponent {
  $attrs: Record<string, unknown>
  is: string | undefined
  options: string[]
  props: Record<string, unknown>
  propsData: Record<string, unknown>
  settings: Record<string, unknown>
  slots: string[]
}

type Proxy = ComponentPublicInstance & Record<string, unknown> & {
  $options: { druxt?: LegacyDruxtOptions, name?: string, components?: Record<string, unknown> }
  model: unknown
  fetchState: { pending: boolean, error: unknown }
  component: LegacyComponent
}

/**
 * Gets the `druxt` option as Vue merged it for the component.
 *
 * It is read at call time, so `extends` has been applied.
 */
const options = (vm: Proxy): LegacyDruxtOptions => vm.$options.druxt || {}

/** What `druxt.stored` says now: the key of what the module shows, and whether the store holds it. */
const storedOf = (vm: Proxy): { key?: unknown, held?: unknown } | undefined => {
  const { stored } = options(vm)
  return typeof stored === 'function' ? stored.call(vm, vm) || {} : undefined
}

/** Gets the result of the 1.x `slots(h)` as the contract's slots. `slots` is called with the 1.x `h`. */
const legacySlots = (vm: Proxy, h: LegacyCreateElement): DruxtSlots => {
  const slots = options(vm).slots?.call(vm, h) || {}
  return Object.fromEntries(Object.entries(slots).map(([name, render]) => [name, (attrs?: Record<string, unknown>) => render(attrs) as never]))
}

/**
 * Gets the module's slots as 1.x's `getScopedSlots()` did: those of `slots(h)`, and the default slot the parent
 * passes, which is given the module's propsData.
 */
const scopedSlots = (vm: Proxy, h: LegacyCreateElement): DruxtSlots => {
  const slots = legacySlots(vm, h)
  const template = vm.$slots.default
  if (template) slots.default = (attrs?: Record<string, unknown>) => template({ ...(options(vm).propsData?.call(vm, vm) || {}), ...attrs }) as never
  return slots
}

/**
 * Splits the module's propsData as 1.x's `getModulePropsData()` did.
 *
 * `props` has what the wrapper declares. `$attrs` has the rest, beside the attributes set on the module. Vue 2's
 * `$attrs` had no class, style or listener, so none is in it.
 */
const modulePropsData = (vm: Proxy, wrapperProps: Record<string, unknown> = {}): Partial<Pick<LegacyComponent, '$attrs' | 'props' | 'propsData'>> => {
  const hook = options(vm).propsData
  if (!hook) return {}
  const propsData: Record<string, unknown> = { langcode: vm.lang, ...hook.call(vm, vm) }
  const declared = Object.keys(wrapperProps)
  const set = Object.entries(vm.$attrs).filter(([key]) => key !== 'class' && key !== 'style' && !/^on[A-Z]/.test(key))
  return {
    $attrs: Object.fromEntries([...set, ...Object.entries(propsData).filter(([key]) => !declared.includes(key))]),
    props: Object.fromEntries(Object.entries(propsData).filter(([key]) => declared.includes(key))),
    propsData,
  }
}

/** Builds the 1.x `this.component` from what a fetch resolved and the module's propsData now. */
const legacyComponent = (vm: Proxy, resolved: Resolved): LegacyComponent => ({
  $attrs: {},
  props: {},
  propsData: {},
  is: resolved.is,
  options: resolved.options,
  settings: resolved.settings,
  slots: resolved.slots,
  ...modulePropsData(vm, Object.fromEntries(resolved.props.map((key) => [key, {}]))),
})

/** Copies the module's `data()` for the payload: the module's own keys, without their reactivity. */
const snapshot = (vm: Proxy): Record<string, unknown> =>
  Object.fromEntries(Object.entries(toRaw(vm.$data) as Record<string, unknown>).filter(([key]) => !OWN_DATA.has(key)))

/** The value or the modelValue that the parent gives. */
const givenModel = (vm: Proxy): unknown => {
  const { value, modelValue } = vm.$props as { value?: unknown, modelValue?: unknown }
  return value !== undefined ? value : modelValue
}

/** Passes the module's model to core's, which the wrapper reads. No `input` is emitted for the parent's own value. */
const passModel = (vm: Proxy, entry: Held, quiet = vm.model === (vm.$props as { value?: unknown }).value): void => {
  if (entry.ctx.model.value === vm.model) return
  entry.quiet = quiet
  try {
    entry.ctx.model.value = vm.model
  } finally {
    entry.quiet = false
  }
}

/**
 * Writes what a payload carried into the instance's `data()`, as Nuxt 2 restored a `fetch()`.
 *
 * The payload is the server's, another instance's, or this instance's own once an overtaken fetch has set its data.
 * It is written at once, because a watcher does not run again on the server.
 */
const restoreData = (vm: Proxy, entry: Held): void => {
  const carried = entry.legacy.value
  if (!carried) return
  const data = vm.$data as Record<string, unknown>
  for (const [key, value] of Object.entries(carried)) {
    if (key in data) data[key] = value
  }
  // The payload has no model, so the one that an overtaken fetch set goes back to what it replaced.
  if (!('model' in carried) && entry.fetchedModel && entry.fetchedModel.value === vm.model) vm.model = entry.fetchedModel.before
  passModel(vm, entry)
  if (entry.resolved.value) vm.component = legacyComponent(vm, entry.resolved.value)
  vm.fetchState.pending = false
  vm.fetchState.error = null
}

/**
 * The 1.x `DruxtModule`, on the 2.x contract.
 *
 * A module written as `extends: DruxtModule` with a `druxt` option keeps working.
 *
 * Each `druxt` hook is called with the component as `this`, as 1.x called it. It is translated to the contract that
 * `useDruxtModule()` runs. The hooks are `componentOptions`, `fetchConfig`, `settings`, `fetchData`, `propsData`,
 * `slots(h)` with the 1.x `h`, and `template`.
 *
 * The module context that core provides is the same. So a 2.x composable works under a 1.x module, and a 1.x mixin
 * works under a 2.x module.
 *
 * It keeps what a 1.x module uses:
 *
 * - `value` and `input`, beside `modelValue` and `update:modelValue`.
 * - `this.model`, `this.lang`, `this.$fetch()` and `this.$fetchState`.
 * - `this.component`, with the wrapper's name, candidates, settings, props and slots.
 * - The methods `getModuleComponents()`, `getModulePropsData()`, `getScopedSlots()`, `getWrapperData()`, `error()`
 *   and `isFetchCurrent()`.
 * - The `stored` setting, by which a module fetches again when the store loses what it shows.
 *
 * What `fetchData` wrote to `data()` is sent in the payload, as Nuxt 2's `fetch()` sent it. So a hydrating page
 * restores it without a fetch.
 *
 * Vue 3 passes the options to `extends`, and not `setup()`. So the contract is wired in `beforeCreate`, which every
 * module that extends this one inherits.
 *
 * @example <caption>A 1.x custom module, unchanged</caption> @lang js
 * export default {
 *   name: 'DruxtCustom',
 *   extends: DruxtModule,
 *   druxt: {
 *     componentOptions: ({ type }) => [[type], ['default']],
 *     async fetchData() { this.items = await this.$druxt.getCollection('node--page') },
 *     propsData: ({ items }) => ({ items }),
 *     slots(h) { return { default: () => h('ul', this.items.map((item) => h('li', item.attributes.title))) } },
 *   },
 * }
 */
export default defineComponent({
  name: 'DruxtModule',

  props: {
    ...druxtModuleProps,
    /**
     * The 1.x `v-model` value. The module reads it as `this.model`.
     *
     * `modelValue` is the 2.x prop, and either works.
     */
    // `String` is listed before `Boolean`, or Vue reads an empty string as `true`.
    value: { type: [Array, String, Boolean, Date, Number, Object], default: undefined },
  },

  // The list is spread, because Vue types `emits` as a mutable array. `input` is the 1.x `v-model` event, and it is
  // emitted beside `update:modelValue`.
  emits: [...druxtModuleEmits, 'input'],

  data(vm) {
    const props = vm.$props as { value?: unknown, modelValue?: unknown }
    return {
      /**
       * The 1.x `this.model`.
       *
       * It starts as the `value` prop, or as the `modelValue` prop without one. The module or its wrapper sets it
       * after.
       */
      model: props.value !== undefined ? props.value : props.modelValue,
      /** The 1.x `this.$fetchState`. */
      fetchState: { pending: true, error: null as unknown },
      /** The 1.x `this.component`: the wrapper that resolved, its candidates and settings, and what it is given. */
      component: { $attrs: {}, is: 'DruxtWrapper', options: [], props: {}, propsData: {}, settings: {}, slots: [] } as LegacyComponent,
    }
  },

  computed: {
    /** The 1.x `this.lang`: the `langcode` prop, or the page's language without one, as `useDruxtModule()` has it. */
    lang(): string | undefined {
      const page = held.get((this as unknown as { $: ComponentInternalInstance }).$)?.page
      return (this as unknown as { langcode?: string }).langcode || page?.value
    },
    /** The 1.x `this.$fetchState`. It is the same object as `fetchState`. */
    $fetchState(): { pending: boolean, error: unknown } {
      return (this as unknown as Proxy).fetchState
    },
  },

  watch: {
    // A new `value` from the parent becomes the model, and one the parent clears clears it.
    value() {
      const vm = this as unknown as Proxy
      vm.model = givenModel(vm)
    },
    // A change to the module's own model is passed to core's model. From there it reaches the wrapper and the
    // parent, as 1.x's `input` did. A value the parent set itself is not sent back to it.
    model() {
      const vm = this as unknown as Proxy
      const entry = held.get(vm.$)
      if (entry?.ctx) passModel(vm, entry)
    },
  },

  beforeCreate() {
    const instance = getCurrentInstance()!
    const vm = this as unknown as Proxy
    const entry = (): Held => held.get(instance)!

    // Runs a hook, and records its outcome as 1.x's `$fetchState` recorded it. A call to `this.error()` or a throw
    // ends the fetch with the error.
    const outcome = async (run: () => unknown): Promise<void> => {
      try {
        await run()
        const errored = entry().errored
        if (errored !== undefined) {
          entry().errored = undefined
          throw errored
        }
      } catch (error) {
        vm.fetchState.error = error
        vm.fetchState.pending = false
        throw error
      }
    }

    const legacy = shallowRef<Record<string, unknown> | undefined>()
    const resolved = shallowRef<Resolved | undefined>()
    const registered = (name: string): Component | undefined =>
      (instance.type as { components?: Record<string, Component> }).components?.[name] || instance.appContext.components[name]
    const contract: DruxtModuleContract = {
      async fetchConfig() {
        entry().run = { is: 'DruxtWrapper', options: [] }
        await entry().ready
        vm.fetchState.pending = true
        vm.fetchState.error = null
        // An error recorded outside a hook is not this fetch's.
        entry().errored = undefined
        // What this fetch is for, for a module with `druxt.stored`.
        entry().fetchKey = storedOf(vm)?.key
        entry().staleAnswer = false
        entry().flushed = false
        entry().generation = flushGeneration(entry().ctx.store)
        await outcome(() => options(vm).fetchConfig?.call(vm))
      },
      componentOptions: () => {
        const sets = (options(vm).componentOptions?.call(vm, vm) || []) as never
        // Core asks for the candidates only when the module resolves a wrapper. They are kept for `this.component`.
        const candidates = getModuleComponents(vm.$options.name || 'DruxtModule', sets, vm.lang as string | undefined, (candidate) => !!registered(candidate))
        entry().run = { is: candidates.find((candidate) => candidate.global)?.name || 'DruxtWrapper', options: candidates.map((candidate) => candidate.name) }
        return sets
      },
      settings: (_ctx, wrapperSettings) => {
        const settings = options(vm).settings
        // 1.x called `settings` with the `druxt` option as `this`, and the component as the first argument.
        return (settings ? settings.call(options(vm), vm, wrapperSettings) : wrapperSettings) as never
      },
      async fetchData(_ctx, settings) {
        const before = vm.model
        try {
          await outcome(() => options(vm).fetchData?.call(vm, settings as Record<string, unknown>))
        } finally {
          vm.fetchState.pending = false
        }
        // The model is sent too when the hook set it, on this fetch or on one before it.
        if (vm.model !== before && vm.model !== givenModel(vm)) entry().fetchedModel = { value: vm.model, before }
        const model = entry().fetchedModel
        legacy.value = { ...snapshot(vm), ...(model && model.value === vm.model ? { model: toRaw(vm.model) } : {}) }
        // What 1.x kept in `this.component` once a fetch had ended.
        const { is, options: candidates } = entry().run
        const wrapper = await readWrapperData(registered(is))
        resolved.value = { is, options: candidates, settings: (settings || {}) as Record<string, unknown>, slots: Object.keys(scopedSlots(vm, entry().h)), props: Object.keys(wrapper.props) }
        // A module with `druxt.stored` fetches again once a fetch settles with an answer that is not for what it
        // shows now: its key changed, `isFetchCurrent()` refused the answer, or the store was flushed meanwhile and
        // so kept nothing of it. A failed fetch is not tried again.
        //
        // A flush is read from the store itself, as 1.x read it from the store's `flush*` mutations. A cache clear
        // during a module's first fetch changes nothing `stored` says: the store held nothing before it or after.
        const now = import.meta.client ? storedOf(vm) : undefined
        // The render that follows reads both. A watcher sets them later in the browser, and not at all on the server,
        // where no parent hears an `input`.
        passModel(vm, entry(), import.meta.server || undefined)
        vm.component = legacyComponent(vm, resolved.value)
        const flushed = entry().flushed || flushGeneration(entry().ctx.store) !== entry().generation
        if (now && (flushed || entry().staleAnswer || now.key !== entry().fetchKey)) {
          queueMicrotask(() => {
            if (!instance.isUnmounted) void entry().ctx.refresh()
          })
        }
      },
      propsData: () => {
        if (!entry().isCreated.value) return {}
        return { ...(options(vm).propsData?.call(vm, vm) || {}) }
      },
      // The development tools ask for a hydrating module's slots before `data()` has run, too.
      slots: () => (entry().isCreated.value ? legacySlots(vm, entry().h) : {}),
      template: options(vm).template as DruxtModuleContract['template'],
      // The 1.x `value` is one of the module's own inputs, as the language is. A change to it runs the pipeline
      // again.
      watch: () => [(instance.props as { value?: unknown }).value],
      state: { legacy, resolved },
      // A payload with no legacy data was built by something other than this module. It is not restored, so the
      // module fetches again.
      restore: () => {
        // A payload can be there before `data()` has run. `created()` then writes it.
        if (entry().isCreated.value) restoreData(vm, entry())
        return legacy.value !== undefined
      },
    }

    let created = () => {}
    const ready = new Promise<void>((resolve) => {
      created = resolve
    })

    // A name in `slots(h)` resolves as 1.x resolved it: against the module's own components, then the app's.
    // The module's own have those of the module it extends.
    const h = createLegacyH((name) => (vm.$options.components?.[name] as Component | undefined) || instance.appContext.components[name] || name)

    held.set(instance, { render: () => null as never, route: useRoute(), page: useDruxtPageLangcode(), ctx: undefined as never, h, ready, created, isCreated: ref(false), legacy, staleAnswer: false, flushed: false, generation: 0, quiet: false, run: { is: 'DruxtWrapper', options: [] }, resolved, registered })
    entry().render = useDruxtModule(instance.props as DruxtModuleProps, contract)

    // `useDruxtModule()` provided the context for this instance's children, so the instance's own `inject()` cannot
    // see it. It is read from the instance's provides.
    entry().ctx = (instance as unknown as { provides: Record<symbol, DruxtModuleContext> }).provides[DRUXT_MODULE as symbol]!

    // The 1.x `value` is the model from the first render, for the wrapper and for the parent.
    const value = (instance.props as { value?: unknown }).value
    if (value !== undefined) entry().ctx.model.value = value

    // 1.x's `input` goes out with each `update:modelValue` the module emits: one for each update of the wrapper, and
    // one for a value the module sets itself. Core emits those, so the event is added where the instance emits.
    const emit = instance.emit
    instance.emit = ((event: string, ...args: unknown[]) => {
      emit(event, ...args)
      if (event === 'update:modelValue' && !entry().quiet) emit('input', ...args)
    }) as typeof instance.emit
  },

  created() {
    const vm = this as unknown as Proxy
    const entry = held.get(vm.$)!
    entry.isCreated.value = true
    entry.created()

    const ctx = entry.ctx

    // Core's model comes back as `this.model`. A wrapper that emits `update:modelValue` sets it, and so does the
    // parent.
    watch(() => ctx.model.value, (value) => {
      if (value !== vm.model) vm.model = value
    })

    // A resolved wrapper means the fetch has settled, whether it came from a fetch or from the payload.
    watch(() => ctx.wrapper.value, (is) => {
      vm.component.is = is
      if (is) vm.fetchState.pending = false
    })

    // `this.component` follows what the newest fetch resolved, from this instance or from the payload, and the
    // module's propsData, as 1.x rebuilt it when a prop changed.
    watch([entry.resolved, () => ctx.propsData.value], ([record]) => {
      if (record) vm.component = legacyComponent(vm, record)
    }, { immediate: true })

    // 0.26.0's `druxt.stored`. A flush that takes what the module shows out of the store, such as the one a sign-out
    // makes, has the module fetch again. It shows what it has until the answer arrives. A fetch that is running
    // notes the flush, and the module fetches again once that fetch settles.
    if (import.meta.client && typeof options(vm).stored === 'function') {
      watch(() => {
        const { key, held: has } = storedOf(vm) || {}
        return [key, !!has] as const
      }, ([key, has], [from, had]) => {
        if (key !== from || !had || has) return
        if (vm.fetchState.pending) entry.flushed = true
        else void ctx.refresh()
      })
    }

    // The data the payload carried before `data()` had run. The pipeline has not run here yet: it waits for this.
    restoreData(vm, entry)
  },

  methods: {
    /** The 1.x `this.$fetch()`. It runs the module's pipeline again. */
    $fetch(): Promise<void> {
      return held.get((this as unknown as Proxy).$)!.ctx.refresh()
    },
    /** The 1.x method that gets the wrapper candidates, most specific first. */
    getModuleComponents() {
      const vm = this as unknown as Proxy
      const name = vm.$options.name || 'DruxtModule'
      const sets = (options(vm).componentOptions?.call(vm, vm) || []) as never
      return getModuleComponents(name, sets, vm.lang as string | undefined, (candidate) => !!(vm.$options.components?.[candidate] || vm.$.appContext.components[candidate]))
    },
    /**
     * The 1.x method that splits the module's propsData for a wrapper.
     *
     * @param wrapperProps - The props the wrapper declares, as `getWrapperData()` gives them.
     * @returns The `props` the wrapper declares, the `$attrs` it does not, and the whole `propsData`.
     */
    getModulePropsData(wrapperProps: Record<string, unknown> = {}): Record<string, unknown> {
      return modulePropsData(this as unknown as Proxy, wrapperProps)
    },
    /** The 1.x method that gets the slots, with the default slot the parent passes. Each is rendered with the 1.x `h`. */
    getScopedSlots(): DruxtSlots {
      const vm = this as unknown as Proxy
      return scopedSlots(vm, held.get(vm.$)!.h)
    },
    /**
     * The 1.x method that reads a wrapper's `druxt` settings and declared props.
     *
     * @param component - The wrapper's registered name.
     * @returns The settings and the props. Both are empty for a name with no component.
     */
    getWrapperData(component: string): Promise<LegacyWrapperData> {
      return readWrapperData(held.get((this as unknown as Proxy).$)!.registered(component))
    },
    /**
     * The 1.x method that reports an error, to render as `DruxtDebug`.
     *
     * It records the error, as 1.x did. The hook it was called from then ends with the error. So a module that
     * returns `this.error(err)` from `fetchData` gets the same `DruxtDebug` that a throw gets.
     *
     * Outside a hook, the error is recorded in `$fetchState.error`, and the module keeps rendering.
     */
    error(error: unknown): void {
      const vm = this as unknown as Proxy
      vm.fetchState.error = error
      held.get(vm.$)!.errored = error
    },
    /**
     * 0.26.0's check for a fetch's answer: whether it is still for what the module shows.
     *
     * It is, when the language is the one the fetch started with and, for a module with `druxt.stored`, the key is
     * the one it started with. A module sets its data from an answer only then. An answer it refuses is fetched for
     * again once the fetch settles, by a module with `druxt.stored`.
     *
     * @param lang - The language the fetch started with.
     * @returns Whether the answer is the module's to use.
     */
    isFetchCurrent(lang?: string): boolean {
      const vm = this as unknown as Proxy
      const entry = held.get(vm.$)!
      const now = storedOf(vm)
      // Called outside a fetch, such as from a module's own method, there is no key to compare.
      const current = vm.lang === lang && (!now || entry.fetchKey === undefined || now.key === entry.fetchKey)
      if (!current) entry.staleAnswer = true
      return current
    },
  },

  render(): VNode {
    const render = held.get(getCurrentInstance()!)?.render
    return render ? render() : (null as never)
  },
})
