import type { DruxtTemplateConfig } from '@druxt/core/types'

/** The data object of the 1.x `createElement`, as a 1.x module's `slots(h)` writes it. */
export interface LegacyVNodeData {
  attrs?: Record<string, unknown>
  props?: Record<string, unknown>
  domProps?: Record<string, unknown>
  on?: Record<string, ((...args: unknown[]) => unknown) | Array<(...args: unknown[]) => unknown>>
  nativeOn?: Record<string, (...args: unknown[]) => unknown>
  class?: unknown
  style?: unknown
  key?: string | number
  ref?: string
  slot?: string
  scopedSlots?: Record<string, (props?: Record<string, unknown>) => unknown>
}

/** A 1.x module's `druxt` option. It holds the hooks that `DruxtModule` called with the component as `this`. */
export interface LegacyDruxtOptions {
  componentOptions?: (this: unknown, vm: unknown) => Array<Array<string | undefined>>
  fetchConfig?: (this: unknown) => unknown
  settings?: (this: unknown, vm: unknown, wrapperSettings: Record<string, unknown>) => Record<string, unknown>
  fetchData?: (this: unknown, settings: Record<string, unknown>) => unknown
  propsData?: (this: unknown, vm: unknown) => Record<string, unknown>
  slots?: (this: unknown, h: LegacyCreateElement) => Record<string, (attrs?: Record<string, unknown>) => unknown>
  template?: DruxtTemplateConfig | { debug?: string }
  /**
   * 0.26.0's `stored`: a key for what the module shows, and whether the store still holds it.
   *
   * In the browser the module fetches again when the store loses it, and shows what it has until the answer.
   */
  stored?: (this: unknown, vm: unknown) => { key?: unknown, held?: unknown } | undefined
}

/** The 1.x `h`. It is called as `h(tag)`, `h(tag, children)` or `h(tag, data, children)`. */
export type LegacyCreateElement = (tag: unknown, data?: unknown, children?: unknown) => unknown
