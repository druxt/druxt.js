import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { isMapKey, mergeDeep } from '@druxt/client'
import type { DruxtClientQuery } from '@druxt/client'

/**
 * A list as the comma list JSON:API takes, such as `uid,field_tags`. So is an object whose keys are all indexes, as
 * flat keys such as `include[0]` nest to, in the order of its indexes. Any other value is returned as it came.
 */
const commaList = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.join(',')
  if (value && typeof value === 'object' && Object.keys(value).length && Object.keys(value).every((key) => /^\d+$/.test(key))) {
    return Object.entries(value).sort(([a], [b]) => Number(a) - Number(b)).map(([, item]) => item).join(',')
  }
  return value
}

/**
 * Params that read `include` and `sort` as a comma list or as a list.
 *
 * The library reads a comma list only, and throws on a list. A query object may hold a list, and a query string
 * such as `include[]=uid` parses to one.
 */
class ListParams extends DrupalJsonApiParams {
  override initializeWithQueryObject(input: Record<string, unknown>): this {
    return super.initializeWithQueryObject({
      ...input,
      ...('include' in input ? { include: commaList(input.include) } : {}),
      ...('sort' in input ? { sort: commaList(input.sort) } : {}),
    })
  }
}

/** Whether a value is a plain object, which a flat key can be nested into. */
const isPlain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** A list as an object of its indexes, which an indexed flat key can join. Any other value is returned as it came. */
const byIndex = (value: unknown): unknown => (Array.isArray(value) ? { ...(value as unknown[]) } : value)

/**
 * A key's value, with what an earlier flat key nested under it. Objects are merged level by level, so each key keeps
 * its value whatever the order. Any other value replaces the one held.
 */
const join = (held: unknown, value: unknown): unknown => {
  const joined = byIndex(value)
  return isPlain(held) && isPlain(joined) ? mergeDeep(held, joined) : value
}

/** The key parts that are never nested, as they would reach an object's prototype. */
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Nests the flat keys of a query object, such as `fields[node--page]`, as a query string's are nested.
 *
 * The library keeps a flat key as it was given. The request is still right, but the query object then has no
 * fieldset under `fields`, and whatever reads it takes a sparse answer for the whole resource.
 *
 * A flat key joins a nested one of the same name, and an indexed one, such as `include[2]`, joins a list. A key with
 * an empty part, such as `filter[tags][]`, and one that would reach an object's prototype stay as they are. A key the
 * new object can keep no value under, such as `__proto__`, is left out: a write to it would name the object's
 * prototype.
 *
 * @param query - The query object.
 * @returns A new query object. The one given is not changed.
 */
const nestFlatKeys = (query: Record<string, unknown>): Record<string, unknown> => {
  if (!Object.keys(query).some((key) => key.includes('['))) return query
  const nested: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(query)) {
    if (!isMapKey(key)) continue
    const parts = /^[^[\]]+(?:\[[^[\]]+\])+$/.test(key) ? key.replace(/\]/g, '').split('[') : [key]
    if (parts.length === 1 || parts.some((part) => UNSAFE.has(part))) {
      nested[key] = join(nested[key], value)
      continue
    }
    let at = nested
    for (const part of parts.slice(0, -1)) {
      const held = byIndex(at[part])
      at[part] = isPlain(held) ? { ...held } : {}
      at = at[part] as Record<string, unknown>
    }
    const last = parts[parts.length - 1]!
    at[last] = join(at[last], value)
  }
  return nested
}

/**
 * A JSON:API query as `DrupalJsonApiParams`.
 *
 * The query can be a query string, a query object or another params object. An `include` or `sort` given as a list
 * reads as its comma list.
 *
 * It reads what the client reads. A query string may start with a `?`. A query object or a params object may have flat
 * keys, such as `fields[node--page]`, which are nested as a query string's are. An object that has `getQueryString()`
 * and no `getQueryObject()` is read through its string: the library would take it for a query object, and read it as
 * empty.
 *
 * @param query - The query, or nothing for an empty one.
 *
 * @example @lang ts
 * getDrupalJsonApiParams({ include: ['uid', 'field_tags'] }).getQueryString() // 'include=uid%2Cfield_tags'
 */
export const getDrupalJsonApiParams = (query?: DruxtClientQuery | Record<string, unknown>): DrupalJsonApiParams => {
  const source = query as { getQueryString?: unknown, getQueryObject?: unknown } | undefined
  let given: unknown = query
  if (source && typeof source === 'object') {
    if (typeof source.getQueryObject === 'function') given = (source.getQueryObject as () => unknown)()
    else if (typeof source.getQueryString === 'function') given = String((source.getQueryString as () => string)())
  }
  const read = typeof given === 'string' ? given.replace(/^\?/, '') : isPlain(given) ? nestFlatKeys(given) : given
  return new ListParams().initialize(read as Parameters<DrupalJsonApiParams['initialize']>[0])
}
