import type { Ref } from 'vue'
import { createError, useNuxtApp, useRequestEvent, useState } from '#imports'
import type { NuxtApp } from '#app'
import { DRUXT_API_BASE } from '@druxt/core/routes'
import type { DruxtBlockPlacement, DruxtHeldPlacement } from './types'

/**
 * The key of the Nuxt state that holds the page's placements. The payload carries the state once.
 *
 * In the state, a theme's placements are under `<theme>:<lang>`. A placement that was read alone is under
 * `@<name>:<lang>`. `-` stands for no language.
 */
export const DRUXT_BLOCKS_STATE = 'druxt:blocks'

/**
 * Reads a theme's placements for a language.
 *
 * On the server they come from the placements the process holds. In the browser they come from the site's placements
 * route.
 */
export type DruxtPlacementsReader = (theme: string, lang?: string) => Promise<DruxtBlockPlacement[]>

/** What `useDruxtPlacements()` returns. */
export interface DruxtPlacements {
  /**
   * The placements read on this page, by key.
   *
   * Each value is a list: a theme's placements, or the one placement that was read alone.
   */
  state: Ref<Record<string, DruxtBlockPlacement[]>>

  /** Gets the key that a theme's placements for a language are held under. */
  keyFor: (theme: string, lang?: string) => string

  /**
   * Gets a theme's placements for a language.
   *
   * It returns the placements already held. Otherwise it reads them once, however many regions and blocks ask at the
   * same time.
   */
  get: (theme: string, lang?: string) => Promise<DruxtBlockPlacement[]>

  /**
   * Gets one placement for a language, by its machine name or uuid, and the key it is held under.
   *
   * It comes from a theme that is already held. Otherwise it is read alone, and held under `@<name>:<lang>`. The
   * server answers that read from the placements it holds for the placement's theme.
   */
  one: (name: string, lang?: string) => Promise<{ key: string, placement: DruxtBlockPlacement }>
}

/** An app's reads in flight, and the client's cache generation they were started in. */
interface AppReads {
  /** The client's cache generation when the reads started. */
  generation: number
  /** The reads in flight, by key. */
  pending: Map<string, Promise<unknown>>
}

/** Each app's reads in flight. */
const reads = new WeakMap<NuxtApp, AppReads>()

/**
 * Turns a failed read of a placements route into an error the module renders.
 *
 * The error has the route's status, and the message the route sent, such as the message of `DRUXT_E08001`. An error
 * without a status code is returned as it is.
 */
const routeError = (error: unknown): unknown => {
  const failure = error as { statusCode?: number, statusMessage?: string, data?: { message?: string, data?: { message?: string } } }
  if (typeof failure?.statusCode !== 'number') return error
  const message = failure.data?.data?.message || failure.data?.message
  return createError({ statusCode: failure.statusCode, statusMessage: failure.statusMessage, message: message ? `${failure.statusCode}: ${message}` : `${failure.statusCode}: ${failure.statusMessage || 'The block placements could not be read.'}` })
}

/** Makes a test for the placement with a machine name or a uuid. */
const named = (name: string) => (placement: DruxtBlockPlacement) => placement.id === name || placement.attributes.drupal_internal__id === name

/**
 * Gets the page's block placements.
 *
 * A theme's placements for a language are read once for each page, and held in Nuxt state. So every region and block
 * of that theme shares one read, and a hydrated page reads none.
 *
 * - On the server, they come through the request from the placements the process holds. The process reads Drupal
 *   with the build's credentials.
 * - In the browser, they come from the site's `/api/_druxt/blocks/<theme>/<lang>` route, and never from Drupal.
 * - A `DruxtBlock` that names a placement and no region reads that one placement, through
 *   `/api/_druxt/blocks/-/<lang>/<name>`.
 *
 * The Druxt store's `clearCache()` empties them, so the next read asks again.
 *
 * Call it in `setup()`. The request cannot be reached from a hook after an await.
 *
 * @returns The state, `keyFor()`, `get()` and `one()`.
 */
export const useDruxtPlacements = (): DruxtPlacements => {
  const nuxtApp = useNuxtApp()
  const state = useState<Record<string, DruxtBlockPlacement[]>>(DRUXT_BLOCKS_STATE, () => ({}))
  const event = import.meta.server ? useRequestEvent() : undefined

  // On the server, the reads go through the request's context, which the blocks server plugin sets. Without the
  // plugin, a read rejects.
  const missing = () => Promise.reject(createError({ statusCode: 500, message: 'The block placements are read through the @druxt/blocks server plugin, which is not installed.' }))
  const readTheme: DruxtPlacementsReader = import.meta.server
    ? (theme, lang) => (event?.context.druxtBlocks ? event.context.druxtBlocks(theme, lang) : missing())
    : (theme, lang) => $fetch<DruxtBlockPlacement[]>(`${DRUXT_API_BASE}/blocks/${encodeURIComponent(theme)}/${encodeURIComponent(lang || '-')}`).catch((error) => { throw routeError(error) })
  const readOne = (name: string, lang?: string): Promise<DruxtHeldPlacement> => (import.meta.server
    ? (event?.context.druxtBlock ? event.context.druxtBlock(name, lang) : missing())
    : $fetch<DruxtHeldPlacement>(`${DRUXT_API_BASE}/blocks/-/${encodeURIComponent(lang || '-')}/${encodeURIComponent(name)}`).catch((error) => { throw routeError(error) }))
  const keyFor = (theme: string, lang?: string) => `${theme}:${lang || '-'}`

  /**
   * Gets the app's reads in flight.
   *
   * When the client's caches have been cleared since the last call, the reads start afresh, and the page's
   * placements are emptied.
   */
  const inFlight = (): Map<string, Promise<unknown>> => {
    const generation = nuxtApp.$druxt?.cacheGeneration || 0
    let app = reads.get(nuxtApp)
    if (!app || app.generation !== generation) {
      if (app) state.value = {}
      app = { generation, pending: new Map() }
      reads.set(nuxtApp, app)
    }
    return app.pending
  }

  /**
   * Reads once for each key. Callers share a read in flight, and what it returns is held under the key.
   *
   * A read that a cache clear overtook is not held. It was made before the clear, as for the last visitor, and the
   * read after the clear may have landed first. When nothing has read since the clear, the read is made again.
   */
  const share = <T>(key: string, read: () => Promise<T>, held: (value: T) => DruxtBlockPlacement[]): Promise<T> => {
    const pending = inFlight()
    if (!pending.has(key)) {
      const request = read().then((value) => {
        if (reads.get(nuxtApp)?.pending !== pending) return value
        if (inFlight() !== pending) return share(key, read, held)
        state.value = { ...state.value, [key]: held(value) }
        return value
      }).finally(() => {
        if (pending.get(key) === request) pending.delete(key)
      })
      pending.set(key, request)
    }
    return pending.get(key) as Promise<T>
  }

  // The placements of a hydrated page count for the caches the page starts with. A clear before the first read then
  // empties them too.
  inFlight()

  return {
    state,
    keyFor,
    get(theme, lang) {
      if (!theme) throw new TypeError('[druxt] useDruxtPlacements().get() needs a theme, such as \'umami\'.')
      inFlight()
      const key = keyFor(theme, lang)
      const held = state.value[key]
      if (held) return Promise.resolve(held)
      return share(key, () => readTheme(theme, lang), (placements) => placements)
    },
    async one(name, lang) {
      if (!name) throw new TypeError('[druxt] useDruxtPlacements().one() needs a placement\'s machine name or uuid.')
      inFlight()
      const suffix = `:${lang || '-'}`

      // A theme that is already held for the language may have the placement. Then there is no request.
      for (const [key, placements] of Object.entries(state.value)) {
        if (key.startsWith('@') || !key.endsWith(suffix)) continue
        const found = placements.find(named(name))
        if (found) return { key, placement: found }
      }

      const key = `@${name}${suffix}`
      const held = state.value[key]?.[0]
      if (held) return { key, placement: held }
      const { placement } = await share(key, () => readOne(name, lang), (value) => [value.placement])
      return { key, placement }
    },
  }
}
