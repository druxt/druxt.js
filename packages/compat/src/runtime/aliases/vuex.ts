// Vuex's component helpers, on top of compat's `$store`: `mapState`, `mapGetters`, `mapActions` and `mapMutations`.
// A 1.x wrapper that imports them from `vuex` gets these.
//
// Each helper takes an optional namespace, then an array or an object, as Vuex's did.

type Host = { $store: { state: Record<string, Record<string, unknown>>, dispatch: (type: string, payload?: unknown) => unknown, commit: (type: string, payload?: unknown) => unknown, getters: Record<string, unknown> } }
type Map = string[] | Record<string, string | ((this: Host, state: unknown, getters?: unknown) => unknown)>

/** A store's `dispatch` or `commit`, as a function in a map is given it. `root` calls it outside the namespace. */
type Call = (type: string, payload?: unknown, options?: { root?: boolean }) => unknown
type CallMap = string[] | Record<string, string | ((this: Host, call: Call, ...args: never[]) => unknown)>

/** Reads a helper's arguments: the namespace, without a trailing slash, and the map as pairs of key and value. */
const normalize = (namespace: string | Map, map?: Map): { namespace: string, entries: Array<[string, string | ((this: Host, state: unknown, getters?: unknown) => unknown)]> } => {
  const prefix = typeof namespace === 'string' ? namespace.replace(/\/$/, '') : ''
  const source = (typeof namespace === 'string' ? map : namespace) || []
  const entries: Array<[string, string | ((this: Host, state: unknown, getters?: unknown) => unknown)]> = Array.isArray(source) ? source.map((key) => [key, key]) : Object.entries(source)
  return { namespace: prefix, entries }
}

/**
 * Vuex's `mapState`.
 *
 * Each computed reads the namespace's state on `this.$store.state`, by a key or through a function.
 */
export const mapState = (namespace: string | Map, map?: Map): Record<string, (this: Host) => unknown> => {
  const { namespace: prefix, entries } = normalize(namespace, map)
  return Object.fromEntries(entries.map(([key, value]) => [key, function (this: Host) {
    const state = prefix ? this.$store.state[prefix] : this.$store.state
    return typeof value === 'function' ? value.call(this, state, this.$store.getters) : (state as Record<string, unknown> | undefined)?.[value]
  }]))
}

/** Vuex's `mapGetters`. 2.x stores have no getters, so each computed reads undefined, and warns. */
export const mapGetters = (namespace: string | Map, map?: Map): Record<string, (this: Host) => unknown> => {
  const { namespace: prefix, entries } = normalize(namespace, map)
  return Object.fromEntries(entries.map(([key, value]) => [key, function (this: Host) {
    return this.$store.getters[[prefix, typeof value === 'string' ? value : key].filter(Boolean).join('/')]
  }]))
}

/**
 * Makes the methods of `mapActions()` and `mapMutations()`.
 *
 * A name calls the action or the mutation of that name. A function is called with the component as `this`, then the
 * store's `dispatch` or `commit` in the namespace, then the method's own arguments, as Vuex called it.
 */
const mapCalls = (method: 'dispatch' | 'commit', namespace: string | CallMap, map?: CallMap): Record<string, (this: Host, ...args: unknown[]) => unknown> => {
  const { namespace: prefix, entries } = normalize(namespace as string | Map, map as Map | undefined)
  const typeOf = (type: string) => [prefix, type].filter(Boolean).join('/')
  return Object.fromEntries(entries.map(([key, value]) => [key, function (this: Host, ...args: unknown[]) {
    if (typeof value !== 'function') return this.$store[method](typeOf(value), args[0])
    const call: Call = (type, payload, options) => this.$store[method](options?.root ? type : typeOf(type), payload)
    return (value as (this: Host, ...args: unknown[]) => unknown).call(this, call, ...args)
  }]))
}

/** Vuex's `mapActions`. Each method dispatches `namespace/name`. */
export const mapActions = (namespace: string | CallMap, map?: CallMap) => mapCalls('dispatch', namespace, map)

/** Vuex's `mapMutations`. Each method commits `namespace/name`, which on 2.x calls the action of that name. */
export const mapMutations = (namespace: string | CallMap, map?: CallMap) => mapCalls('commit', namespace, map)

/** Vuex's `createNamespacedHelpers`. It returns the four helpers, bound to one namespace. */
export const createNamespacedHelpers = (namespace: string) => ({
  mapState: (map: Map) => mapState(namespace, map),
  mapGetters: (map: Map) => mapGetters(namespace, map),
  mapActions: (map: CallMap) => mapActions(namespace, map),
  mapMutations: (map: CallMap) => mapMutations(namespace, map),
})
