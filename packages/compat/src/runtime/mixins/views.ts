import type { ComponentInternalInstance, ComponentOptionsMixin, PropType } from 'vue'
import { isMapKey, ownValue } from '@druxt/core/routes'
import { druxtViewProps } from '@druxt/views/runtime'
import { DruxtEntityContextMixin } from './entity'
import { givenValue, langcode, legacyModelMixin } from './model'

type Display = { display_plugin?: string, display_options?: Record<string, unknown> }
type View = { display?: Record<string, Display> } | undefined
type Parent = { $props?: Record<string, unknown>, $parent?: Parent | null, $emit?: (event: string, ...args: unknown[]) => void }
type ViewHost = { view?: View, resources?: unknown[], $parent?: Parent | null }

/**
 * Finds the `DruxtView` above a wrapper.
 *
 * It is the first parent with a `displayId` prop. That is the wrapper's parent, or a parent further up when an async
 * wrapper's shell is between them. The search stops after four parents.
 */
const moduleOf = (vm: { $parent?: Parent | null }): Parent | undefined => {
  let parent = vm.$parent
  for (let depth = 0; parent && depth < 4; depth++) {
    if (parent.$props && 'displayId' in parent.$props) return parent
    parent = parent.$parent
  }
  return undefined
}

/** A view's model as 1.x wrote it. A wrapper changed it in place, and sent it back as one object. */
interface LegacyViewModel { page?: number | null, filter?: Record<string, unknown>, sort?: string | null }

/** Each view wrapper's model as it was last seen, as JSON, by instance. */
const lastModel = new WeakMap<object, string>()

/** The page, the filters and the sort that the view's parent binds, under their 1.x names. One it does not bind is left out. */
const boundModel = (vm: { $parent?: Parent | null }): LegacyViewModel => {
  const { page, filters, sort } = (moduleOf(vm)?.$props || {}) as { page?: number, filters?: Record<string, unknown>, sort?: string }
  return { ...(page === undefined ? {} : { page }), ...(filters === undefined ? {} : { filter: filters }), ...(sort === undefined ? {} : { sort }) }
}

/** Merges one object over another, deeply. 1.x merged the display over the default display this way. */
const merge = (base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(over)) {
    // A display's keys are Drupal's own. One the merged display can keep no value under, such as `__proto__`, is
    // left out, and any other is read as the display's own.
    if (!isMapKey(key)) continue
    const current = ownValue(out, key)
    out[key] = value && typeof value === 'object' && !Array.isArray(value) && current && typeof current === 'object' && !Array.isArray(current)
      ? merge(current as Record<string, unknown>, value as Record<string, unknown>)
      : value
  }
  return out
}

// The 2.x props a 1.x wrapper reads as they come. `pager` and `model` are 1.x's own below: the display's pager option,
// and the wrapper's model.
const passed = Object.fromEntries(Object.entries(druxtViewProps).filter(([name]) => name !== 'pager' && name !== 'model'))

type Row = { type?: string, options?: { view_mode?: string } } | undefined

/**
 * The 1.x `DruxtViewsViewMixin`, on top of `druxtViewProps`.
 *
 * It gives a view wrapper its `view`, `count` and `langcode` props, and its `model`. It also has `results`, `display`,
 * `pager` and `mode`, as 1.x handed them, made from what 2.x passes:
 *
 * - The 2.x module passes the results as `resources`. So `results` reads the resources.
 * - The 2.x module passes the whole view config. So `display` reads the display the module renders, merged over the
 *   default display as 1.x merged it.
 * - `pager` is that display's pager option, with its `type` and its `options`, or `false`. `mode` is the view mode of
 *   its entity row, or `default`.
 * - `count` is a number, 0 when Drupal sent none.
 *
 * `view` is the view's configuration as 2.x passes it. 1.x passed Drupal's document, read as `view.data.attributes`.
 *
 * The 1.x `model` carried `page`, `filter` and `sort`, and the module fetched on each change. The 2.x view takes
 * them from its parent, as `v-model:page`, `v-model:filters` and `v-model:sort`. So a change to this model is emitted
 * from the module as `update:page`, `update:filters` or `update:sort`. A parent that binds them paginates, and what it
 * sets them to is the model's.
 *
 * The 2.x module's own model is the view's results. So this mixin has no `modelValue`, and new results leave the
 * wrapper's `model` as it is.
 */
export const DruxtViewsViewMixin: ComponentOptionsMixin = {
  mixins: [DruxtEntityContextMixin],
  props: {
    ...passed,
    value: { type: Object as PropType<LegacyViewModel>, default: () => ({ page: null }) },
    count: { type: Number, default: 0 },
    langcode,
  },
  emits: ['input'],
  data(this: { $: ComponentInternalInstance, $parent?: Parent | null, value: LegacyViewModel }) {
    return { model: givenValue(this) === undefined ? { ...this.value, ...boundModel(this) } : this.value }
  },
  computed: {
    /** The display's pager option, as Views configures it, or `false` when it has none. */
    pager(this: { display: { display_options?: { pager?: unknown } } }): unknown {
      return this.display.display_options?.pager || false
    },
    /** The view mode of the display's entity row, and `default` for any other row. */
    mode(this: { display: { display_options?: { row?: Row } } }): string {
      const row = this.display.display_options?.row
      return (row?.type?.includes('entity:') && row.options?.view_mode) || 'default'
    },
    /** The view's results: the `resources` the 2.x module passes. */
    results(this: ViewHost): unknown[] {
      return this.resources || []
    },
    /** The display the module renders, merged over the default display. */
    display(this: ViewHost): Record<string, unknown> {
      const displays = this.view?.display
      if (!displays) return {}
      const id = (moduleOf(this)?.$props?.displayId as string | undefined) || 'default'
      if (id === 'default' || !displays[id]) return (displays.default || displays[id] || {}) as Record<string, unknown>
      return merge((displays.default || {}) as Record<string, unknown>, displays[id] as Record<string, unknown>)
    },
  },
  created(this: { $: object, $watch: (source: () => string, callback: (to: string, from: string) => void) => void, $parent?: Parent | null, model: LegacyViewModel | undefined }) {
    lastModel.set(this.$, JSON.stringify(this.model || {}))
    // What the parent sets its page, its filters or its sort to is the model's too. The model as last seen has it, so
    // the parent does not hear it again.
    this.$watch(() => JSON.stringify(boundModel(this)), (_to, from) => {
      // One the parent no longer sets is empty again, as 1.x's model had it.
      const empty: LegacyViewModel = { page: null, filter: {}, sort: null }
      const cleared = Object.fromEntries(Object.keys(JSON.parse(from)).map((key) => [key, empty[key as keyof LegacyViewModel]]))
      this.model = Object.assign(this.model || {}, cleared, boundModel(this))
      lastModel.set(this.$, JSON.stringify(this.model))
    })
  },
  watch: {
    value(this: { model: unknown }, to: unknown) {
      this.model = to
    },
    // The watcher is deep, because a wrapper sets `model.page` in place. The old and the new value are then the
    // same object. So the model as last seen is kept apart, to tell what changed.
    model: {
      deep: true,
      handler(this: { $: object, $parent?: Parent | null, $emit: (event: string, ...args: unknown[]) => void, value: unknown }, to: LegacyViewModel | undefined, was: LegacyViewModel | undefined) {
        // 1.x emitted `input` for a model the wrapper replaced, and none for one it changed in place.
        if (to !== was && to !== this.value) this.$emit('input', to)

        const from = JSON.parse(lastModel.get(this.$) || '{}') as LegacyViewModel
        lastModel.set(this.$, JSON.stringify(to || {}))

        const parent = moduleOf(this)
        const emit = parent?.$emit
        if (!emit || !to) return
        if (to.page !== from.page) emit.call(parent, 'update:page', to.page ?? undefined)
        if (to.sort !== from.sort) emit.call(parent, 'update:sort', to.sort ?? undefined)
        if (JSON.stringify(to.filter || {}) !== JSON.stringify(from.filter || {})) emit.call(parent, 'update:filters', to.filter || {})
      },
    },
  },
}

/**
 * The 1.x `DruxtViewsFilterMixin`.
 *
 * It gives an exposed filter's wrapper its `filter` and `value` props, and its `model`.
 */
export const DruxtViewsFilterMixin: ComponentOptionsMixin = {
  mixins: [legacyModelMixin([Array, String, Boolean, Number] as unknown as PropType<unknown>)],
  props: {
    filter: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
  },
}

/**
 * The 1.x `DruxtViewsFiltersMixin`.
 *
 * It gives the exposed filters' wrapper its `filters`, `options`, `type` and `value` props, and its `model`. A change
 * to the model is not emitted, as on 1.x. The wrapper emits `input` itself.
 */
export const DruxtViewsFiltersMixin: ComponentOptionsMixin = {
  // 1.x's filters mixin did not emit a change to its model: its wrapper emits `input` when it chooses to, as a form
  // with an Apply button does.
  mixins: [legacyModelMixin(Object as PropType<unknown>, () => ({}), false)],
  props: {
    filters: { type: Array as PropType<Record<string, unknown>[]>, default: () => [] },
    options: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    type: { type: String, default: 'basic' },
  },
}

/**
 * The 1.x `DruxtViewsPagerMixin`.
 *
 * It gives a pager wrapper its `count`, `options`, `resource`, `type` and `value` props, and its `model`.
 */
export const DruxtViewsPagerMixin: ComponentOptionsMixin = {
  mixins: [legacyModelMixin(Number as PropType<unknown>, 0)],
  props: {
    count: { type: [Boolean, Number] as PropType<boolean | number>, default: false },
    options: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    resource: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    type: { type: String, default: 'none' },
  },
}

/**
 * The 1.x `DruxtViewsSortsMixin`.
 *
 * It gives a sorts wrapper its `options`, `sorts`, `type` and `value` props, and its `model`.
 */
export const DruxtViewsSortsMixin: ComponentOptionsMixin = {
  mixins: [legacyModelMixin(String as PropType<unknown>)],
  props: {
    options: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    sorts: { type: Array as PropType<Record<string, unknown>[]>, default: () => [] },
    type: { type: String, default: 'basic' },
  },
}
