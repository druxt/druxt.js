import { isMapKey, ownValue } from '@druxt/core/routes'
import type { DruxtViewFilterValue, DruxtViewPage, DruxtViewPageState } from './types'

/** The query names that are not filters. They are the names Drupal's own view pages use. */
const SORT = 'sort_by'
const PAGE = 'page'

type RouteValue = string | null | undefined | Array<string | null>

// A route gives a repeated name as an array. The first value is the one a view page reads.
const first = (value: RouteValue): string | undefined => {
  const one = Array.isArray(value) ? value[0] : value
  return one === null || one === undefined || one === '' ? undefined : one
}

// A filter's parts as they are read: each part's name, and the parts below it or the values the URL has for it.
type Parts = Map<string, Parts | string[]>

/** How many levels a filter's parts are read to. 1.x read five, with qs. */
const MAX_LEVELS = 5

/**
 * The parts a key names below a filter's own key: `filter[tags][0]` below `filter[tags]` is `['0']`.
 *
 * @param key - The query's key.
 * @param base - The filter's own key.
 * @returns The parts, none for the filter's own key, or undefined for a key that is not the filter's.
 */
const partsBelow = (key: string, base: string): string[] | undefined => {
  if (key === base) return []
  const rest = key.startsWith(`${base}[`) ? key.slice(base.length) : ''
  return /^(?:\[[^[\]]*\])+$/.test(rest) ? rest.slice(1, -1).split('][') : undefined
}

// The value a filter's parts make: a list when every part is a place in one, and named parts otherwise.
const valueOf = (parts: Parts): DruxtViewFilterValue => {
  const entries = [...parts].flatMap(([part, below]): Array<[string, DruxtViewFilterValue]> => {
    // Empty brackets give a list of their own, and any other part one value.
    const value = below instanceof Map ? valueOf(below) : part === '' ? below : below[0]
    return value === undefined ? [] : [[part, value]]
  })
  if (!entries.length) return undefined
  const place = (part: string): number => (part === '' ? Number.POSITIVE_INFINITY : Number(part))
  if (entries.every(([part]) => /^\d*$/.test(part))) {
    return entries.sort(([a], [b]) => place(a) - place(b)).flatMap(([part, value]) => (part === '' && Array.isArray(value) ? value : [value]))
  }
  return Object.fromEntries(entries)
}

/**
 * Reads one filter's value from a query.
 *
 * It is the text under the filter's own key. A filter with named parts, such as a range's `min` and `max`, or with
 * several values has each under a key below its own, as qs writes them: `filter[range][min]`, `filter[tags][0]`.
 *
 * @param query - The route's query.
 * @param base - The filter's own key.
 * @returns Whether the query names the filter, and its value when it has one.
 */
const readFilter = (query: Record<string, RouteValue>, base: string): { held: boolean, value: DruxtViewFilterValue } => {
  let held = false
  const parts: Parts = new Map()
  for (const [key, raw] of Object.entries(query)) {
    const path = partsBelow(key, base)
    if (!path) continue
    held = true
    // A part is the filter's own name in Drupal. One a value cannot be kept under, such as `__proto__`, is left out.
    // So is one nested deeper than any filter's, as a URL can have thousands of levels.
    if (!path.length || path.length > MAX_LEVELS || !path.every(isMapKey)) continue
    const values = (Array.isArray(raw) ? raw : [raw]).filter((value): value is string => typeof value === 'string' && value !== '')
    if (!values.length) continue
    let at = parts
    for (const part of path.slice(0, -1)) {
      const below = at.get(part)
      const next: Parts = below instanceof Map ? below : new Map()
      at.set(part, next)
      at = next
    }
    if (!(at.get(path.at(-1)!) instanceof Map)) at.set(path.at(-1)!, values)
  }
  return { held, value: first(ownValue(query, base)) ?? valueOf(parts) }
}

/**
 * One filter's value as the keys and the text a query keeps it in.
 *
 * Text is under the filter's own key. Each part and each value of a list is under a key below it. An empty value or
 * part is left out.
 *
 * @param key - The filter's own key.
 * @param value - The filter's value.
 * @returns Each key with its text.
 */
const filterPairs = (key: string, value: unknown): Array<[string, string]> => {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.flatMap((item: unknown, index) => filterPairs(`${key}[${index}]`, item))
  if (typeof value === 'object') return Object.entries(value).flatMap(([part, item]) => filterPairs(`${key}[${part}]`, item))
  const text = String(value)
  return text === '' ? [] : [[key, text]]
}

/**
 * A query's keys and values, grouped by the filter each is for.
 *
 * Every filter is then read from its own keys, and the query is gone through once.
 *
 * @param query - The route's query.
 * @param nameOf - Gives the name of a key's filter, or nothing for a key that is no filter's.
 * @returns Each filter's part of the query, in the order the query names them.
 */
const byFilter = (query: Record<string, RouteValue>, nameOf: (key: string) => string | undefined): Array<[string, Record<string, RouteValue>]> => {
  const groups = new Map<string, Array<[string, RouteValue]>>()
  for (const [key, raw] of Object.entries(query)) {
    const name = nameOf(key)
    // A value written to `__proto__` would name the map's prototype, so that filter is not kept.
    if (!name || name === '__proto__') continue
    const group = groups.get(name)
    if (group) group.push([key, raw])
    else groups.set(name, [[key, raw]])
  }
  return [...groups].map(([name, entries]) => [name, Object.fromEntries(entries)])
}

// The filter a view page's key is for. A key with parts, such as `range[min]`, is one of the name before its first bracket.
const nameOf = (key: string): string => /^([^[\]]+)(?:\[[^[\]]*\])+$/.exec(key)?.[1] ?? key

/**
 * Reads a view page's state from its route.
 *
 * The path parameters the page names become the arguments, in order. An argument the path left out ends the list,
 * because a view takes its arguments by position. With `query: false` the query is not read.
 *
 * @param page - The page, from `druxt.views.pages`.
 * @param params - The route's path parameters.
 * @param query - The route's query.
 * @returns The arguments, the exposed filters, the sort and the page.
 */
export const viewPageState = (page: DruxtViewPage, params: Record<string, RouteValue>, query: Record<string, RouteValue>): DruxtViewPageState => {
  const args: string[] = []
  for (const name of page.arguments || []) {
    // An argument's name is the site's own. A path has a parameter for it only as its own, never an inherited member.
    const value = first(ownValue(params, name))
    if (value === undefined) break
    args.push(value)
  }

  const state: DruxtViewPageState = { arguments: args, filters: {}, sort: undefined, page: 0 }
  if (page.query === false) return state

  state.sort = first(ownValue(query, SORT))
  state.page = Math.max(0, Number.parseInt(first(ownValue(query, PAGE)) || '', 10) || 0)
  for (const [name, own] of byFilter(query, nameOf)) {
    if (name === SORT || name === PAGE) continue
    const value = readFilter(own, name).value
    if (value !== undefined) state.filters[name] = value
  }
  return state
}

/**
 * Builds the query a view page's state is kept in.
 *
 * An empty filter, no sort and the first page are left out, so the first page of an unfiltered view has no query.
 *
 * @param state - The exposed filters, the sort and the page.
 * @returns The route query.
 */
export const viewPageQuery = (state: Pick<DruxtViewPageState, 'filters' | 'sort' | 'page'>): Record<string, string> => {
  const query: Record<string, string> = {}
  for (const [name, value] of Object.entries(state.filters)) {
    if (name === SORT || name === PAGE) continue
    for (const [key, text] of filterPairs(name, value)) query[key] = text
  }
  if (state.sort) query[SORT] = state.sort
  if (state.page > 0) query[PAGE] = String(state.page)
  return query
}

/**
 * Builds a view page's query from the query its URL has and the state it changes to.
 *
 * The sort and the page are the state's. A key whose value the change leaves as it was stays as the URL has it, with
 * every value of a repeated key. So does a key with no value, such as a `preview` flag, which the state doesn't hold.
 *
 * @param query - The query the URL has now.
 * @param state - The exposed filters, the sort and the page to change to.
 * @returns The new route query.
 */
export const viewPageChange = (query: Record<string, RouteValue>, state: Pick<DruxtViewPageState, 'filters' | 'sort' | 'page'>): Record<string, RouteValue> => {
  const { filters } = viewPageState({ viewId: '' }, {}, query)
  const next: Array<[string, RouteValue]> = []
  // Whether the change leaves each filter the query names as it was. A filter is compared once, for all its keys.
  const names = new Map<string, boolean>()
  for (const [key, raw] of Object.entries(query)) {
    if (key === SORT || key === PAGE) continue
    const name = nameOf(key)
    if (!names.has(name)) {
      const now = filterPairs(name, ownValue(state.filters, name))
      const same = JSON.stringify(now) === JSON.stringify(filterPairs(name, ownValue(filters, name)))
      names.set(name, same)
      if (!same) next.push(...now)
    }
    if (names.get(name)) next.push([key, raw])
  }
  const added = Object.fromEntries(Object.entries(state.filters).filter(([name]) => !names.has(name)))
  return { ...Object.fromEntries(next), ...viewPageQuery({ ...state, filters: added }) }
}

/** What a view placed on a page owns of the URL's query. */
export interface DruxtViewRouteKeys {
  /** The identifiers of the display's exposed filters. Each is kept under `filter[<identifier>]`. */
  filters: string[]
  /** The values of the display's exposed sorts. `sort` is the view's when it holds one of them. */
  sorts: string[]
  /** The pager's ID, which is its place in `page`. */
  pagerId: number
  /** Whether the display has a pager. */
  paged: boolean
}

/** A view's exposed state, as the URL holds it. */
export interface DruxtViewRouteState {
  filters: Record<string, DruxtViewFilterValue>
  sort: string | undefined
  page: number
}

const filterKey = (identifier: string): string => `filter[${identifier}]`

/**
 * Reads what a view placed on a page owns of a URL's query.
 *
 * The names are the ones 1.x wrote: an exposed filter under `filter[<identifier>]`, the sort under `sort`, and the
 * page in the pager's place in `page`. Drupal keeps every pager of a page in that one value, comma separated in
 * pager ID order, so `0,2` is page 2 of pager 1.
 *
 * A filter's named parts and its several values are each under a key below the filter's own, as 1.x wrote them:
 * `filter[range][min]` and `filter[tags][0]`.
 *
 * @param query - The route's query.
 * @param keys - The view's exposed filters, its sorts and its pager.
 * @returns The filters, the sort and the page, and `held`: the view's filters the URL names, an empty one included.
 */
export const viewRouteState = (query: Record<string, RouteValue>, keys: DruxtViewRouteKeys): DruxtViewRouteState & { held: string[] } => {
  const filters: Record<string, DruxtViewFilterValue> = {}
  const held: string[] = []
  for (const identifier of keys.filters) {
    const read = readFilter(query, filterKey(identifier))
    if (!read.held) continue
    held.push(identifier)
    // A value written to `__proto__` would name the map's prototype, so that filter is not kept.
    if (read.value !== undefined && identifier !== '__proto__') filters[identifier] = read.value
  }
  const sort = first(query.sort)
  const place = String(first(query[PAGE]) ?? '').split(',')[keys.pagerId]
  return {
    filters,
    sort: sort !== undefined && keys.sorts.includes(sort) ? sort : undefined,
    page: keys.paged ? Math.max(0, Number.parseInt(place || '', 10) || 0) : 0,
    held,
  }
}

/**
 * Builds the query that keeps a view's exposed state, from the query the URL has.
 *
 * Only the view's own keys change. A value back at its default is removed, and the rest of the query stays as it is:
 * another view's filters, the other pagers' pages, and keys that are nobody's.
 *
 * @param query - The query the URL has now.
 * @param keys - The view's exposed filters, its sorts and its pager.
 * @param state - The view's filters, sort and page.
 * @returns The new query.
 */
export const viewRouteQuery = (query: Record<string, RouteValue>, keys: DruxtViewRouteKeys, state: { filters?: Record<string, unknown>, sort?: string, page?: number }): Record<string, RouteValue> => {
  const next: Record<string, RouteValue> = { ...query }

  for (const identifier of keys.filters) {
    // An identifier is the view's own name in Drupal. One every object inherits a member for, such as `constructor`,
    // has a value only when the state has one.
    const value = ownValue(state.filters, identifier)
    for (const key of Object.keys(next)) if (partsBelow(key, filterKey(identifier))) delete next[key]
    for (const [key, text] of filterPairs(filterKey(identifier), value)) next[key] = text
  }

  if (state.sort && keys.sorts.includes(state.sort)) next.sort = state.sort
  else if (keys.sorts.includes(first(query.sort) ?? '')) delete next.sort

  if (keys.paged) {
    const current = first(query[PAGE])
    const pages = current === undefined ? [] : current.split(',')
    while (pages.length <= keys.pagerId) pages.push('0')
    pages[keys.pagerId] = String(state.page || 0)
    while (pages.length && !Number.parseInt(pages[pages.length - 1]!, 10)) pages.pop()
    if (pages.length) next[PAGE] = pages.join(',')
    else delete next[PAGE]
  }
  return next
}

/**
 * Reads a view's exposed state from a URL's query before the view's configuration is known.
 *
 * It takes every `filter[<name>]`, the sort and the first pager's page. A view opens with this, so its first read
 * and its key carry the URL's state from the start. `viewRouteState()` then keeps what is the view's own.
 *
 * @param query - The route's query.
 * @returns The filters, the sort and the page the query names.
 */
export const viewRouteGuess = (query: Record<string, RouteValue>): DruxtViewRouteState => {
  const filters: Record<string, DruxtViewFilterValue> = {}
  for (const [name, own] of byFilter(query, (key) => /^filter\[([^[\]]+)\](?:\[[^[\]]*\])*$/.exec(key)?.[1])) {
    const value = readFilter(own, filterKey(name)).value
    if (value !== undefined) filters[name] = value
  }
  return {
    filters,
    sort: first(query.sort),
    page: Math.max(0, Number.parseInt(String(first(query[PAGE]) ?? '').split(',')[0] || '', 10) || 0),
  }
}

