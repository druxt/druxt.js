import { Window } from 'happy-dom'

// Reads a server render's Nuxt payload back into values, as the browser's hydration does, for the standalone checks.

/**
 * The page as a document, to query as a browser would.
 *
 * @param html - The server-rendered page.
 */
export const page = (html: string): Document => new (new Window().DOMParser)().parseFromString(html, 'text/html') as unknown as Document

/**
 * The text of the page's payload script tag, or an empty string for a page with none.
 *
 * @param html - The server-rendered page.
 */
export const payloadText = (html: string): string => page(html).querySelector('script[data-nuxt-data]')?.textContent || ''

/**
 * The payload's flat devalue array. It stores each value once, and an object or an array holds indexes.
 *
 * @param html - The server-rendered page.
 */
export const payloadValues = (html: string): unknown[] => {
  const json = payloadText(html)
  return json ? JSON.parse(json) as unknown[] : []
}

// Devalue's markers for values JSON has no spelling for.
const SPECIAL: Record<number, unknown> = { [-1]: undefined, [-2]: undefined, [-3]: Number.NaN, [-4]: Number.POSITIVE_INFINITY, [-5]: Number.NEGATIVE_INFINITY, [-6]: -0 }

/**
 * The page's payload as values: `data`, `state`, `pinia` and the rest. Vue's reactive wrappers, which Nuxt adds as
 * named types, are read through to the value they wrap.
 *
 * @param html - The server-rendered page.
 */
export const readPayload = (html: string): Record<string, unknown> => {
  const values = payloadValues(html)
  const seen = new Map<number, unknown>()
  const at = (index: number): unknown => {
    if (index < 0) return SPECIAL[index]
    if (seen.has(index)) return seen.get(index)
    const value = values[index]
    if (Array.isArray(value)) {
      if (typeof value[0] === 'string') {
        const [type, ...rest] = value as [string, ...number[]]
        if (type === 'Date') return new Date(rest[0] as unknown as string)
        if (type === 'Set') return new Set(rest.map(at))
        if (type === 'Map') {
          const map = new Map<unknown, unknown>()
          for (let i = 0; i < rest.length; i += 2) map.set(at(rest[i]!), at(rest[i + 1]!))
          return map
        }
        // Reactive, ShallowReactive, Ref, ShallowRef, NuxtError and the like: the wrapped value.
        return at(rest[0]!)
      }
      const list: unknown[] = []
      seen.set(index, list)
      for (const item of value as number[]) list.push(at(item))
      return list
    }
    if (value && typeof value === 'object') {
      const object: Record<string, unknown> = {}
      seen.set(index, object)
      for (const [key, item] of Object.entries(value as Record<string, number>)) object[key] = at(item)
      return object
    }
    return value
  }
  return values.length ? at(0) as Record<string, unknown> : {}
}

/**
 * Every string in a value, at any depth.
 *
 * @param value - The value to walk.
 */
export const strings = (value: unknown, found: string[] = [], seen = new Set<unknown>()): string[] => {
  if (typeof value === 'string') found.push(value)
  else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value)
    const items = value instanceof Map ? [...value.keys(), ...value.values()] : value instanceof Set ? [...value] : Object.values(value)
    for (const item of items) strings(item, found, seen)
  }
  return found
}

/**
 * Whether a string names the backend, under any spelling of its host: the configured origin's, `localhost` or
 * `127.0.0.1` with its port. A longer port that starts with the same digits is another server's.
 *
 * @param backend - The configured backend URL.
 */
export const namesBackend = (backend: URL) => {
  const port = backend.port || (backend.protocol === 'https:' ? '443' : '80')
  const hosts = [...new Set([backend.host, `localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`])]
  return (text: string): boolean => hosts.some((host) => text.split(host).slice(1).some((after) => !/^\d/.test(after)))
}

/**
 * The Druxt module entries of a server render's payload that hold a prerender's `copy`, in their state or the
 * breadcrumb's `read`, by key. A server render that is not a prerender sends references alone.
 *
 * @param html - The server-rendered page.
 */
export const copies = (html: string): string[] => Object.entries((readPayload(html).data || {}) as Record<string, { state?: Record<string, unknown> }>)
  .filter(([key, entry]) => key.startsWith('druxt:') && entry?.state
    && ('copy' in entry.state || (!!entry.state.read && typeof entry.state.read === 'object' && 'copy' in (entry.state.read as object))))
  .map(([key]) => key)
