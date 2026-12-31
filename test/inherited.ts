// Keys named after a member every object inherits, and a watch on the built-ins such a key can reach, for the tests
// of a map whose keys come from a site's data.
import { reactive } from 'vue'

/** A key for each member a plain object inherits and a map's key can name, and a function's `prototype`. */
export const INHERITED_KEYS = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf'] as const

/**
 * The keys a map keeps no value under: `__proto__` names its prototype, a reactive object answers `hasOwnProperty`
 * itself, and Vue keeps `__isVue` and the keys that start with `__v_` for itself.
 */
export const UNKEPT_KEYS: readonly string[] = ['__proto__', 'hasOwnProperty', '__v_isReactive', '__v_isReadonly', '__v_isShallow', '__v_raw', '__v_skip', '__v_isRef', '__isVue']

/**
 * The built-ins a key can reach from a plain object, or from a reactive one: `Object`, its prototype, the methods
 * every object inherits, and the function a reactive object answers `hasOwnProperty` with.
 */
const builtIns = (): object[] => {
  const plain = {} as Record<string, unknown>
  const inherited = Object.getOwnPropertyNames(Object.prototype).filter((name) => name !== '__proto__').map((name) => plain[name])
  return [...new Set([Object, Object.prototype, Function.prototype, ...inherited, reactive({}).hasOwnProperty]
    .filter((value): value is object => typeof value === 'function' || (typeof value === 'object' && value !== null)))]
}

/**
 * Watches the built-ins from now on.
 *
 * @returns A function that puts each built-in back as it was where it can, and names what had changed: a property it
 *   gained, lost, holds another value for, or whose attributes changed. A test calls it to assert that nothing changed. Called again after each test, it
 *   undoes what a failed test left, so the next test starts clean.
 *
 * @example @lang ts
 * let changed: () => string[]
 * beforeEach(() => { changed = watchBuiltIns() })
 * afterEach(() => { changed() })
 *
 * it('writes to its own map', () => {
 *   write('__proto__')
 *   expect(changed()).toEqual([])
 * })
 */
export const watchBuiltIns = (): (() => string[]) => {
  // Each built-in's own properties as they are now. They are kept in a Map, which reads nothing a built-in gains.
  const watched = builtIns().map((object) => ({
    object,
    held: new Map(Reflect.ownKeys(object).map((key) => [key, Object.getOwnPropertyDescriptor(object, key)!])),
    proto: Object.getPrototypeOf(object) as object | null,
  }))
  return () => watched.flatMap(({ object, held, proto }) => {
    const name = typeof object === 'function' ? object.name || 'a function' : 'Object.prototype'
    const found: string[] = []
    if (Object.getPrototypeOf(object) !== proto) {
      Object.setPrototypeOf(object, proto)
      found.push(`${name}: its prototype`)
    }
    for (const key of new Set([...held.keys(), ...Reflect.ownKeys(object)])) {
      const now = Object.getOwnPropertyDescriptor(object, key)
      const before = held.get(key)
      const same = now && before && (['value', 'get', 'set', 'enumerable', 'configurable', 'writable'] as const).every((attribute) => now[attribute] === before[attribute])
      if (same) continue
      // A property that became non-configurable cannot be put back. It is named, and the test's own error stays.
      if (before) Reflect.defineProperty(object, key, before)
      else Reflect.deleteProperty(object, key)
      found.push(`${name}: ${String(key)}${before ? (now ? ' (replaced)' : ' (removed)') : ''}`)
    }
    return found
  })
}
