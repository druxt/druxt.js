// Vuex's component helpers, on top of compat's `$store`: `mapState`, `mapGetters`, `mapActions` and `mapMutations`.
// A 1.x wrapper that imports them from `vuex` gets these.
//
// Each helper takes an optional namespace, then an array or an object, as Vuex's did.

type Host = { $store: { state: Record<string, Record<string, unknown>>, dispatch: (type: string, payload?: unknown) => unknown, commit: (type: string, payload?: unknown) => unknown, getters: Record<string, unknown> } }
type Map = string[] | Record<string, string | ((this: Host, state: unknown, getters?: unknown) => unknown)>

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

/** Vuex's `mapActions`. Each method dispatches `namespace/name`. */
export const mapActions = (namespace: string | Map, map?: Map): Record<string, (this: Host, payload?: unknown) => unknown> => {
  const { namespace: prefix, entries } = normalize(namespace, map)
  return Object.fromEntries(entries.map(([key, value]) => [key, function (this: Host, payload?: unknown) {
    return this.$store.dispatch([prefix, typeof value === 'string' ? value : key].filter(Boolean).join('/'), payload)
  }]))
}

/** Vuex's `mapMutations`. Each method commits `namespace/name`, which on 2.x calls the action of that name. */
export const mapMutations = (namespace: string | Map, map?: Map): Record<string, (this: Host, payload?: unknown) => unknown> => {
  const { namespace: prefix, entries } = normalize(namespace, map)
  return Object.fromEntries(entries.map(([key, value]) => [key, function (this: Host, payload?: unknown) {
    return this.$store.commit([prefix, typeof value === 'string' ? value : key].filter(Boolean).join('/'), payload)
  }]))
}

/** Vuex's `createNamespacedHelpers`. It returns the four helpers, bound to one namespace. */
export const createNamespacedHelpers = (namespace: string) => ({
  mapState: (map: Map) => mapState(namespace, map),
  mapGetters: (map: Map) => mapGetters(namespace, map),
  mapActions: (map: Map) => mapActions(namespace, map),
  mapMutations: (map: Map) => mapMutations(namespace, map),
})
