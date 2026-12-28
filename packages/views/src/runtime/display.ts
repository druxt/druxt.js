import type { DruxtViewConfig } from './types'

/**
 * Reads a display option, with Views' inheritance applied.
 *
 * A Views display inherits every option it does not override. It records the ones it overrides in its options, under
 * `defaults`.
 *
 * - The display's own value counts when it has one, or when `defaults[key]` is `false`, which says it overrides.
 * - Otherwise the `default` display's value is the one in force.
 *
 * A display's `display_options` alone are not enough. The common display overrides only its path, and its own
 * options then give `undefined`. That is how a pager, a row plugin or a field list goes missing.
 *
 * @param view - The view's configuration entity.
 * @param displayId - The display's machine name.
 * @param key - The option's key, such as `pager`, `row` or `fields`.
 * @returns The option in force for that display, or undefined when neither it nor the `default` display sets one.
 *
 * @example @lang ts
 * displayOption<PagerConfig>(view, 'page_1', 'pager')
 */
export const displayOption = <T>(view: DruxtViewConfig | undefined, displayId: string, key: string): T | undefined => {
  const displays = view?.display
  const display = displays?.[displayId]
  const overrides = display?.display_options?.defaults?.[key] === false || !!display?.display_options?.[key]
  const options = overrides ? display?.display_options : displays?.default?.display_options
  return options?.[key] as T | undefined
}
