const warned = new Set()

/**
 * The address of a deprecation's entry on its module's deprecations page.
 *
 * @param {object} registry - The package's deprecation records, its `src/deprecations.json`.
 * @param {string} id - The ID of the deprecation.
 *
 * @returns {string} The URL of the entry.
 *
 * @private
 */
export const deprecationUrl = (registry, id) =>
  `https://druxtjs.org/modules/${registry.module}/deprecations#${id}`

/**
 * Warns, once, that something deprecated is in use.
 *
 * The message is the one in the package's deprecation records, which the
 * deprecations page is generated from, followed by a link to its entry there.
 *
 * @example @lang js
 * import { deprecate } from 'druxt'
 * import deprecations from './deprecations.json'
 *
 * export const deprecated = (id) => deprecate(deprecations, id)
 *
 * @param {object} registry - The package's deprecation records, its `src/deprecations.json`.
 * @param {string} id - The ID of the deprecation.
 *
 * @private
 */
export const deprecate = (registry, id) => {
  const key = `${registry.package}:${id}`
  if (warned.has(key)) return
  warned.add(key)

  const { message } = (registry.deprecations || {})[id] || {}
  console.warn(
    `[${registry.package}] ${message || `Deprecated: ${id}.`} See ${deprecationUrl(registry, id)}`,
  )
}

// Forgets which deprecations have been printed, for the tests.
deprecate.reset = () => warned.clear()
