// Finds which menu source Drupal offers, and reads a whole menu from it. A read is shared between the reads that ask
// at once, and kept for later requests in the server cache.
//
// This file has no Vue or Nuxt code, so a test drives it with a client alone.
import { headersHaveCredentials, httpCacheGeneration, prefixPath } from '@druxt/client'
import type { DruxtClient, JsonApiCollection, JsonApiResource } from '@druxt/client'
import type { DruxtMenuLink, DruxtMenuQuerySettings, DruxtMenuSource, DruxtMenuSourceName } from './types'
import { fromLinkset, fromMenuItems, fromMenuLinkContent } from './tree/sources'

/** No menu source is readable. The menu renders empty. */
export const DRUXT_E09001 = 'DRUXT_E09001'

/**
 * A source failed to answer the detection, other than by refusing.
 *
 * The menu renders empty, and the next read asks again.
 */
export const DRUXT_E09002 = 'DRUXT_E09002'

/** The sources `auto` tries, in order. */
export const DRUXT_MENU_SOURCES: readonly DruxtMenuSourceName[] = ['linkset', 'jsonapi_menu_items', 'menu_link_content']

/** The menu `auto` falls back to asking for. Drupal's System module installs it, so every site has one. */
const PROBE_MENU = 'main'

/** The JSON:API resource type of menu link content. */
const MENU_LINK_CONTENT = 'menu_link_content--menu_link_content'

// The menu's own area of the client's server cache. Its responses are kept without `cache.content`.
const MENU_AREA = { cacheArea: 'menu' }

/** The fields each JSON:API source needs for a link. They are added to any the settings ask for. */
const REQUIRED_FIELDS: Record<Exclude<DruxtMenuSourceName, 'linkset'>, string[]> = {
  jsonapi_menu_items: ['enabled', 'menu_name', 'parent', 'title', 'url', 'weight'],
  menu_link_content: ['bundle', 'enabled', 'link', 'menu_name', 'parent', 'title', 'weight'],
}

/** Where the code runs, and whether it runs in development. Tests replace these functions. */
export const runtime = {
  isServer: (): boolean => typeof window === 'undefined',
  dev: (): boolean => !!import.meta.dev,
}

/** What `readMenu()` takes: the menu to read. */
export interface DruxtMenuReadOptions {
  /** The menu's machine name, such as `main`. */
  name: string
  /** The source to read, as `resolveSource()` answered. With no source, no links are read. */
  source: DruxtMenuSourceName | undefined
  /** The URL language's prefix, such as `es`. It is empty for the default language. */
  prefix?: string
  /** What the two JSON:API sources request. */
  query?: DruxtMenuQuerySettings
  /** Reads past the caches, as after a flush. The result is still kept for later reads. */
  fresh?: boolean
}

// Puts a path under the language prefix. The prefix may come with or without slashes around it. A caller passes the
// prefix the site serves the language at, from the client's `urlPrefix()`, not the langcode.
const under = (prefix: string | undefined, path: string): string => `${prefixPath(prefix)}${path}`

/**
 * Whether Drupal refused a request, with a 403 or a 404.
 *
 * A refusal moves the detection on to the next source. A refused read gives no links.
 */
const refused = (error: unknown): boolean => [403, 404].includes((error as { response?: { status?: number } } | undefined)?.response?.status ?? 0)

/** Whether the client sends a visitor's credentials. Nothing such a client reads may be shared. */
const credentialed = (client: DruxtClient): boolean => !!client.credentialed
  // Signed in with a session, the client holds no token: the site's proxy adds the session to its requests.
  || (!!client.auth?.session && !!client.auth.loggedIn)
  || !!client.auth?.accessToken
  || headersHaveCredentials(client.headers, (client.options?.cache || undefined)?.sessionCookie)

/**
 * Builds the query a menu read sends.
 *
 * - Linkset takes none.
 * - JSON:API Menu Items takes the fields.
 * - Menu link content takes the menu and its enabled links, with the fields.
 *
 * @param source - The source.
 * @param name - The menu's machine name.
 * @param query - The fields the settings ask for. The ones a link needs are added to them.
 * @returns The query string.
 */
export const menuQuery = (source: DruxtMenuSourceName, name: string, query: DruxtMenuQuerySettings = {}): string => {
  if (source === 'linkset') return ''
  const required = REQUIRED_FIELDS[source]
  const fields = Array.isArray(query.fields) ? [...query.fields, ...required] : query.requiredOnly ? required : []
  const params = new URLSearchParams()
  if (source === 'menu_link_content') {
    params.set('filter[enabled]', '1')
    params.set('filter[menu_name]', name)
  }
  if (fields.length) params.set(`fields[${MENU_LINK_CONTENT}]`, [...new Set(fields)].join(','))
  return params.toString()
}

/**
 * Builds the key a menu is stored under within its prefix.
 *
 * The key is the menu's name, its source and the query it sends. So settings that send the same query share one
 * read.
 *
 * @param name - The menu's machine name.
 * @param source - The source. It is undefined when no source is readable.
 * @param query - What the JSON:API sources request.
 * @returns The key.
 */
export const menuKey = (name: string, source: DruxtMenuSourceName | undefined, query?: DruxtMenuQuerySettings): string =>
  JSON.stringify([name, source ?? null, source ? menuQuery(source, name, query) : ''])

// How many times what detection read for each client was let go, as at a login, a logout or a flush. Those of one
// language are counted under its prefix, and those of every language under `undefined`.
const forgets = new WeakMap<DruxtClient, Map<string | undefined, number>>()
// Where a client stands for a prefix: its cache generation, and how many times what detection read there was let go.
const standing = (client: DruxtClient, prefix: string): string =>
  [client.cacheGeneration || 0, forgets.get(client)?.get(undefined) || 0, forgets.get(client)?.get(prefix) || 0].join(':')

// What detection read, by client and URL. The read that follows takes it once, and does not ask again. It is kept
// with where the client stood when it was asked for. So nothing asked for before a clear, a login, a logout or a flush
// is handed on after it.
const probed = new WeakMap<DruxtClient, Map<string, { asked: string, data: unknown }>>()
const keepProbe = (client: DruxtClient, prefix: string, url: string, data: unknown, asked: string): void => {
  if (asked !== standing(client, prefix)) return
  if (!probed.has(client)) probed.set(client, new Map())
  probed.get(client)!.set(url, { asked, data })
}
const takeProbe = (client: DruxtClient, prefix: string, url: string): { data: unknown } | undefined => {
  const held = probed.get(client)?.get(url)
  if (!held) return undefined
  probed.get(client)!.delete(url)
  return held.asked === standing(client, prefix) ? { data: held.data } : undefined
}

/**
 * Lets go of what detection read for a client, and of what a detection still in flight reads.
 *
 * A flush of the menus calls it, so no read after the flush takes a document from before it.
 *
 * @param client - The Druxt client.
 * @param prefix - The URL language's prefix whose documents to let go. Every language's when not given.
 */
export const forgetProbes = (client: DruxtClient, prefix?: string): void => {
  if (prefix === undefined) probed.delete(client)
  const counts = forgets.get(client) || new Map<string | undefined, number>()
  forgets.set(client, counts.set(prefix, (counts.get(prefix) || 0) + 1))
}

// Whether a source answers for a menu. A refusal answers false. Any other failure, such as a 5xx, a timeout or no
// response, is thrown. Development reports it first as DRUXT_E09002, naming the source and the status.
const answers = async (client: DruxtClient, source: DruxtMenuSourceName, prefix: string, name: string): Promise<boolean> => {
  const menu = encodeURIComponent(name)
  const asked = standing(client, prefix)
  try {
    if (source === 'linkset') {
      const url = under(client.urlPrefix(prefix), `/system/menu/${menu}/linkset`)
      const { data } = await client.get<{ linkset?: unknown }>(url, MENU_AREA)
      const answered = Array.isArray(data?.linkset)
      if (answered) keepProbe(client, prefix, url, data, asked)
      return answered
    }
    if (source === 'jsonapi_menu_items') {
      const url = client.buildQueryUrl(under(client.urlPrefix(prefix), `${client.options.endpoint}/menu_items/${menu}`), '')
      const { data } = await client.get<{ data?: unknown }>(url, MENU_AREA)
      const answered = Array.isArray(data?.data)
      if (answered) keepProbe(client, prefix, url, data, asked)
      return answered
    }
    const collection = await client.getCollection(MENU_LINK_CONTENT, `filter[menu_name]=${menu}&page[limit]=1`, prefix, MENU_AREA)
    return Array.isArray(collection?.data)
  } catch (error) {
    if (refused(error)) return false
    if (runtime.dev()) {
      const status = (error as { response?: { status?: number } } | undefined)?.response?.status
      console.warn(`[druxt] ${DRUXT_E09002}: Drupal failed to answer the ${source} menu source (${status ? `status ${status}` : 'no response'}),`
        + ' so this menu renders empty. The next read asks again.')
    }
    throw error
  }
}

// Finds the first source that answers for the menu. When the menu itself is unreadable from every source, it finds
// the first that answers for `main`.
const detect = async (client: DruxtClient, prefix: string, name: string): Promise<DruxtMenuSourceName | undefined> => {
  for (const menu of [...new Set([name || PROBE_MENU, PROBE_MENU])]) {
    for (const source of DRUXT_MENU_SOURCES) {
      if (await answers(client, source, prefix, menu)) return source
    }
  }
  if (runtime.dev()) {
    console.warn(`[druxt] ${DRUXT_E09001}: Drupal offers no menu source Druxt can read, so menus render empty. Turn on`
      + ' system.feature_flags:linkset_endpoint, or install JSON:API Menu Items, or let the visitor view menu link content.')
  }
  return undefined
}

// The source `auto` resolved to, for each backend. It is held for the process until a cache clear.
interface Held { generation: number, source: Promise<DruxtMenuSourceName | undefined> }
const HOLD = Symbol.for('druxt.menuSource')
const shared = globalThis as typeof globalThis & Record<symbol, unknown>
const held = (shared[HOLD] || (shared[HOLD] = new Map())) as Map<string, Held>

// A signed-in client's own detection, shared by the menus of its request. The server makes a client for each request.
const signedIn = new WeakMap<DruxtClient, Held>()

/**
 * Lets go of the source held for a client's backend, and of its signed-in detection. The next read then detects again.
 *
 * What the detection read is let go too, and so is what a detection still in flight reads.
 *
 * The browser calls it at a login or a logout.
 *
 * @param client - The Druxt client.
 */
export const forgetSource = (client: DruxtClient): void => {
  held.delete(client.indexKey)
  signedIn.delete(client)
  forgetProbes(client)
}

/**
 * Finds which source a menu is read from.
 *
 * A source the site names is used as it is. `auto` asks Drupal:
 *
 * - It asks for linkset, then JSON:API Menu Items, then menu link content, and takes the first that answers for the
 *   menu.
 * - When the menu is unreadable from every source, it takes the first that answers for `main`.
 * - A 403 or a 404 moves on to the next source.
 *
 * The answer is held for each backend, for the process, until a cache clear.
 *
 * A client that sends credentials reuses the source the process holds. When it holds none, or holds that no source
 * is readable, the client detects once for itself, because a signed-in visitor may read what others cannot. Its
 * answer is never held for others.
 *
 * @param client - The Druxt client.
 * @param setting - `druxt.menu.source`.
 * @param prefix - The URL language's prefix to ask under.
 * @param name - The menu asked for, which the detection reads. It is `main` when not given.
 * @returns The source, or undefined when none is readable. Development reports that as `DRUXT_E09001`.
 * @throws When a source fails other than by refusing. The promise rejects, development reports it as
 *   `DRUXT_E09002`, and nothing is held.
 *
 * @example @lang ts
 * const source = await resolveSource(useNuxtApp().$druxt, 'auto', 'es')
 */
export const resolveSource = async (client: DruxtClient, setting: DruxtMenuSource = 'auto', prefix = '', name = PROBE_MENU): Promise<DruxtMenuSourceName | undefined> => {
  if (setting !== 'auto') return setting

  const key = client.indexKey
  const generation = httpCacheGeneration()
  const entry = held.get(key)
  const current = entry && entry.generation === generation ? entry : undefined

  if (current && !credentialed(client)) return current.source

  if (credentialed(client)) {
    // A source that answers everyone answers this visitor. None held, or a detection that failed, says nothing of what
    // this visitor may read.
    const shared = await current?.source.catch(() => undefined)
    if (shared) return shared
    const own = signedIn.get(client)
    if (own && own.generation === generation) return own.source
    const detection: Held = { generation, source: detect(client, prefix, name) }
    signedIn.set(client, detection)
    // A failure is not an answer, so the next read asks again.
    detection.source.catch(() => { if (signedIn.get(client) === detection) signedIn.delete(client) })
    return detection.source
  }

  const mine: Held = { generation, source: detect(client, prefix, name) }
  held.set(key, mine)
  const release = () => { if (held.get(key) === mine) held.delete(key) }
  // A failure is not an answer. An answer that a request turned out to make with credentials is not everyone's
  // either. Both are released.
  mine.source.then(() => { if (credentialed(client)) release() }, release)
  return mine.source
}

// How long each read's links may be kept, keyed by the list the read returned.
const lifetimes = new WeakMap<DruxtMenuLink[], number>()

/**
 * Tells how long a menu read may be kept.
 *
 * It is the shortest Cache-Control lifetime of the documents the menu was read from. It is 0 for a read made with
 * credentials, and for a refused read.
 *
 * @param links - A list `readMenu()` returned.
 * @returns Seconds.
 */
export const menuLifetime = (links: DruxtMenuLink[]): number => lifetimes.get(links) ?? 0

// A resource without its links. The links name the backend, so none may reach the payload.
const withoutLinks = (resource: JsonApiResource): JsonApiResource => {
  const { links: _links, relationships, ...rest } = resource
  if (!relationships) return rest as JsonApiResource
  return {
    ...rest,
    relationships: Object.fromEntries(Object.entries(relationships).map(([name, value]) => {
      const { links: _related, ...kept } = (value || {}) as Record<string, unknown>
      return [name, kept]
    })),
  } as JsonApiResource
}

// The reads Drupal refused, by the list each returned.
const refusals = new WeakSet<DruxtMenuLink[]>()

/**
 * Tells whether Drupal refused a menu read, with a 403 or a 404. An empty menu that Drupal answered is not refused.
 *
 * @param links - A list `readMenu()` returned.
 */
export const menuRefused = (links: DruxtMenuLink[]): boolean => refusals.has(links)

// Reads the menu from its source, as links, with the documents it came from. A fresh read replaces detection's answer,
// so it drops the answer and never returns it.
const fetchMenu = async (client: DruxtClient, source: DruxtMenuSourceName, name: string, prefix: string, query: string, fresh: boolean): Promise<{ links: DruxtMenuLink[], documents: unknown[] }> => {
  const menu = encodeURIComponent(name)
  const read = async <T>(url: string): Promise<T> => {
    const probe = takeProbe(client, prefix, url)
    return probe && !fresh ? probe.data as T : (await client.get<T>(url, fresh ? { ...MENU_AREA, bypassCache: true } : MENU_AREA)).data
  }
  // A link goes under the prefix the site serves the language at, which is not always its langcode.
  const at = client.urlPrefix(prefix)
  if (source === 'linkset') {
    const data = await read<unknown>(under(at, `/system/menu/${menu}/linkset`))
    return { links: fromLinkset(data, at), documents: [data] }
  }
  if (source === 'jsonapi_menu_items') {
    const data = await read<JsonApiCollection>(client.buildQueryUrl(under(at, `${client.options.endpoint}/menu_items/${menu}`), query))
    return { links: fromMenuItems([data], at), documents: [data] }
  }
  const collections = await client.getCollectionAll(MENU_LINK_CONTENT, query, prefix, fresh ? { ...MENU_AREA, bypassCache: true } : MENU_AREA)
  return { links: fromMenuLinkContent(collections, at), documents: collections }
}

// The reads of each client. Each entry is a read's promise, so reads that start together share one.
interface ClientReads { generation: number, reads: Map<string, Promise<DruxtMenuLink[]>> }
const reads = new WeakMap<DruxtClient, ClientReads>()

/**
 * Reads a whole menu from its source, as flat links.
 *
 * The links are the parsers' output, with each JSON:API resource without its own links.
 *
 * - Reads with the same client, prefix, source and query share one request.
 * - On the server, the result is kept for the client. It is also kept for later requests in the server cache, for
 *   as long as Drupal allows, unless the client sends credentials.
 * - In the browser, one client serves the whole tab across a login, so a read is shared only while it is in flight.
 * - A refused read gives no links. Any other failure throws, and the next read tries again.
 *
 * @param client - The Druxt client.
 * @param options - The menu, its source, language prefix and query.
 * @returns The menu's links, flat, in Drupal's order.
 * @throws When the options have no `name`, and when the read fails other than by a refusal.
 *
 * @example @lang ts
 * const links = await readMenu(useNuxtApp().$druxt, { name: 'main', source: 'linkset', prefix: 'es' })
 * const tree = buildTree(links, { maxDepth: 2 })
 */
export const readMenu = async (client: DruxtClient, options: DruxtMenuReadOptions): Promise<DruxtMenuLink[]> => {
  const { name, source, prefix = '', query, fresh = false } = options
  if (!name) throw new TypeError('readMenu() needs a menu name')
  if (!source) return []

  if (!reads.has(client)) reads.set(client, { generation: client.cacheGeneration || 0, reads: new Map() })
  const cache = reads.get(client)!

  // The client's `clearCache()` moves its generation on. These reads are then emptied.
  if (cache.generation !== (client.cacheGeneration || 0)) {
    cache.reads.clear()
    cache.generation = client.cacheGeneration || 0
  }

  // The query is built once, so the request sends the query the key names, whatever the settings become meanwhile.
  const sent = menuQuery(source, name, query)
  // A read is kept by the URL prefix it resolves to, so a menu asked without a langcode and the same menu asked by
  // the default language's langcode are one read.
  const key = JSON.stringify([client.urlPrefix(prefix), name, source, sent])
  if (fresh || !cache.reads.has(key)) {
    // The menu's documents are read through the client's server cache, in an area of the menu's own. So a later server
    // request reads them from there, where the client may keep them, and builds its links from them.
    const request = fetchMenu(client, source, name, prefix, sent, fresh).then(({ links, documents }) => {
      const result = links.map((link) => (link.entity ? { ...link, entity: withoutLinks(link.entity) } : link))
      const lifetime = (document: unknown) => (typeof client.cacheLifetime === 'function' ? client.cacheLifetime(document) : 0)
      lifetimes.set(result, credentialed(client) || !documents.length ? 0 : Math.min(...documents.map(lifetime)))
      return result
    }, (error: unknown) => {
      // A refused read gives no links, and is kept nowhere. The next one asks Drupal again.
      if (!refused(error)) throw error
      drop()
      const none: DruxtMenuLink[] = []
      refusals.add(none)
      return none
    })
    const drop = () => { if (cache.reads.get(key) === request) cache.reads.delete(key) }
    cache.reads.set(key, request)
    // A failed read is dropped, so the next one tries again. In a browser, every read is dropped once it settles.
    request.then(() => { if (!runtime.isServer()) drop() }, drop)
    return request
  }
  return cache.reads.get(key)!
}
