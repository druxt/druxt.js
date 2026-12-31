// cspell:ignore Mostrar submenú (Spanish, in a toggle label example)
// The accessible name of a collapsible menu's disclosure button. This file is pure, so the Nuxt module and the runtime
// share it.

import { ownValue } from '@druxt/core/routes'

/** The disclosure button's accessible name, when the settings give none for the language. */
export const DRUXT_MENU_TOGGLE_LABEL = 'Show %title submenu'

/**
 * Builds the disclosure button's accessible name for a link, from `druxt.menu.toggleLabel`.
 *
 * @param setting - One label, or one per langcode.
 * @param title - The link's title. It replaces `%title`.
 * @param langcode - The menu's language. It picks a label from a map.
 * @returns The label, such as `Show Recipes submenu`.
 *
 * @example @lang ts
 * toggleLabel({ es: 'Mostrar el submenú %title' }, 'Recetas', 'es')
 * // 'Mostrar el submenú Recetas'
 */
export const toggleLabel = (setting: string | Record<string, string> | undefined, title: string, langcode?: string): string => {
  // A langcode is the site's own. One every object inherits a member for, such as `constructor`, has a label only
  // when the setting gives it one.
  const label = typeof setting === 'string' ? setting : (langcode && ownValue(setting, langcode)) || DRUXT_MENU_TOGGLE_LABEL
  // A function gives the title as it is. In a text, `$&` and `$$` stand for something else.
  return label.replaceAll('%title', () => title)
}
