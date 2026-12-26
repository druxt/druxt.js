// Reads and writes of a plain object used as a map, when its keys are a site's data: a language prefix, a resource
// type, a field name.

/**
 * Reads the value a map holds under a key as its own.
 *
 * A plain object inherits members such as `constructor`, `toString` and `__proto__`. A plain read of a key of that
 * name gives the member. This read gives undefined, as for any key the map does not hold, unless the map holds a
 * value of its own there: a Drupal field can be named `constructor`.
 *
 * A reactive map is read as a plain read reads it, so its reader runs again when the key is set.
 *
 * @param map - The map, or nothing.
 * @param key - The key.
 * @returns The map's own value, or undefined when it holds none.
 *
 * @example @lang ts
 * ownValue({ es: 'Español' }, 'es') // 'Español'
 * ownValue({ es: 'Español' }, 'constructor') // undefined
 */
export const ownValue = <T>(map: Readonly<Record<string, T>> | null | undefined, key: string): T | undefined => {
  if (map === null || map === undefined) return undefined
  // The read comes first. A reactive map records it, and an own-property check alone is recorded by none.
  const value = map[key]
  return Object.hasOwn(map, key) ? value : undefined
}

/**
 * Whether a map can keep a value under a key, and give it back.
 *
 * It cannot under two keys:
 *
 * - A write to `__proto__` replaces the map's prototype, and stores no value.
 * - A reactive object answers `hasOwnProperty` with a function of its own, whatever it holds there.
 *
 * A caller uses such a value without storing it, or treats the key as one it does not know.
 *
 * @param key - The key.
 * @returns False for `__proto__` and `hasOwnProperty`, and true for any other key.
 *
 * @example @lang ts
 * if (isMapKey(prefix)) menus[prefix] = links
 */
export const isMapKey = (key: string): boolean => key !== '__proto__' && key !== 'hasOwnProperty'
