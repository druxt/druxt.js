import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { effect, reactive } from 'vue'
import { isMapKey, ownValue } from '../../packages/client/src'
import { INHERITED_KEYS, UNKEPT_KEYS, watchBuiltIns } from '../inherited'

let changed: () => string[]
beforeEach(() => { changed = watchBuiltIns() })
// What a failed test changed on a built-in is put back, so the next test starts clean.
afterEach(() => { changed() })

describe('ownValue()', () => {
  it('reads the value a map holds, a falsy one too', () => {
    expect(ownValue({ en: 'English' }, 'en')).toBe('English')
    expect(ownValue({ count: 0, empty: '', none: null }, 'count')).toBe(0)
    expect(ownValue({ count: 0, empty: '', none: null }, 'empty')).toBe('')
    expect(ownValue({ count: 0, empty: '', none: null }, 'none')).toBeNull()
  })

  it('reads a missing key, and no map at all, as undefined', () => {
    expect(ownValue({ en: 'English' }, 'es')).toBeUndefined()
    expect(ownValue(undefined, 'en')).toBeUndefined()
    expect(ownValue(null, 'en')).toBeUndefined()
  })

  it.each(INHERITED_KEYS)('reads %s as a missing key on a map that holds no value there', (name) => {
    expect(ownValue({ en: 'English' } as Record<string, unknown>, name)).toBeUndefined()
    expect(ownValue(reactive({ en: 'English' }) as Record<string, unknown>, name)).toBeUndefined()
    expect(ownValue(Object.create(null) as Record<string, unknown>, name)).toBeUndefined()
  })

  it.each(INHERITED_KEYS)('reads the value a map holds as its own under %s', (name) => {
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    const map = Object.fromEntries([[name, 'held']])
    expect(ownValue(map, name)).toBe('held')
    expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
  })

  it('reads through a reactive map as a plain read does, so a reader runs again when the key is set', () => {
    const map = reactive<Record<string, Record<string, string>>>({})
    const read: Array<string | undefined> = []
    effect(() => { read.push(ownValue(ownValue(map, 'es'), 'main')) })
    map.es = {}
    map.es.main = 'Principal'
    expect(read).toEqual([undefined, undefined, 'Principal'])
  })
})

describe('isMapKey()', () => {
  it('takes any ordinary key, the empty one and one named after an inherited method too', () => {
    for (const key of ['', 'en', 'node--page', 'undefined', 'constructor', 'prototype', 'toString', 'valueOf']) expect(isMapKey(key), key).toBe(true)
  })

  it.each(UNKEPT_KEYS)('refuses %s, which a map cannot keep a value under and give it back', (key) => {
    expect(isMapKey(key)).toBe(false)
  })

  it.each(INHERITED_KEYS)('says of %s whether a plain map and a reactive one give back what they are given', (name) => {
    for (const map of [{} as Record<string, unknown>, reactive({} as Record<string, unknown>)]) {
      const value = { held: true }
      if (isMapKey(name)) map[name] = value
      expect(ownValue(map, name)).toEqual(isMapKey(name) ? value : undefined)
      expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
    }
    expect(changed()).toEqual([])
  })

  // Vue answers a read of some of these keys itself, records no read of the others, and hands a map that holds one
  // of three back raw.
  const VUE_KEYS = ['__v_isReactive', '__v_isReadonly', '__v_isShallow', '__v_raw', '__v_skip', '__v_isRef', '__isVue']

  it.each(VUE_KEYS)('refuses %s, which Vue keeps for itself on a reactive map', (key) => {
    expect(isMapKey(key)).toBe(false)
    expect(UNKEPT_KEYS).toContain(key)
  })

  it.each(VUE_KEYS)('runs a reader of a reactive map again when %s is set, or refuses the key', (key) => {
    const map = reactive({} as Record<string, unknown>)
    const read: unknown[] = []
    effect(() => { read.push(ownValue(map, key)) })
    if (isMapKey(key)) map[key] = 'held'
    expect(read).toEqual(isMapKey(key) ? [undefined, 'held'] : [undefined])
  })

  it.each(['__v_isReadonly', '__v_raw', '__v_skip'])('keeps a map in a state reactive, as %s is never stored in it', (key) => {
    const state = reactive({ links: {} as Record<string, unknown> })
    if (isMapKey(key)) state.links[key] = { main: [] }
    const read: unknown[] = []
    effect(() => { read.push(ownValue(state.links, 'fr')) })
    state.links.fr = 'later'
    expect(read).toEqual([undefined, 'later'])
  })

  it('keeps the other prefixes of a state\'s map, as a map replaced with one under `__v_raw` is never written', () => {
    const state = reactive({ links: { en: { main: 'Main' } } as Record<string, Record<string, string>> })
    const prefix = '__v_raw'
    if (isMapKey(prefix)) state.links = { ...state.links, [prefix]: { ...ownValue(state.links, prefix), main: 'Principal' } }
    expect(ownValue(state.links, 'en')).toEqual({ main: 'Main' })
  })
})

describe('watchBuiltIns()', () => {
  // A property made non-configurable cannot be put back by anything, so this file leaves that attribute alone.
  it.each(['enumerable', 'writable'] as const)('names a built-in property whose `%s` attribute alone changed, and puts it back', (attribute) => {
    const before = Object.getOwnPropertyDescriptor(Object.prototype, 'toString')!
    // The value stays the same function.
    Object.defineProperty(Object.prototype, 'toString', { [attribute]: !before[attribute] })
    try {
      expect(changed()).toEqual(['Object.prototype: toString (replaced)'])
      expect(Object.getOwnPropertyDescriptor(Object.prototype, 'toString')).toEqual(before)
    }
    finally {
      Object.defineProperty(Object.prototype, 'toString', before)
    }
  })
})
