import { deprecate } from './utils/deprecate'

import deprecations from './deprecations.json'

/**
 * Warns, once, that something this package has deprecated is in use.
 *
 * @param {string} id - The ID of the deprecation, a key of `deprecations.json`.
 *
 * @private
 */
export const deprecated = (id) => deprecate(deprecations, id)
