import type { Storage } from 'unstorage'
import { MISSING } from '../missing'
import type { Schema as SchemaData } from '../types'

export { MISSING }

/**
 * What the hold generates schemas with.
 *
 * A new generator is made after each clear, because a generator keeps the configuration it has read.
 */
export interface SchemaGenerator {
  getSchemaById(id: string): Promise<SchemaData | undefined>
}

/** What `createSchemaHold()` takes. */
export interface SchemaHoldOptions {
  /** Nitro storage: memory, or a driver that a site shares across instances. */
  storage: Storage

  /** The build this hold serves. A new deploy never reads an old one's schemas. */
  buildId: string

  /**
   * Makes a new generator for a language's URL prefix, which is empty for the language served with none.
   *
   * A generator is made again after each clear.
   */
  create: (prefix: string) => Promise<SchemaGenerator>

  /**
   * Gets the Drupal the generators read, as its base URL.
   *
   * A schema is held with it, and a schema held from another Drupal is never served. A server can start with another
   * base URL on the storage it had before, and the build and the epoch are then the same.
   */
  backend?: () => Promise<string>

  /** Called with each failed generation, whether or not a held schema covers the failure. */
  onError?: (id: string, error: unknown) => void

  /**
   * The seconds a failed generation stands for its schema. Requests in that time do not read Drupal again.
   *
   * A failure does not stand when this is not set.
   */
  failureMaxAge?: number

  /**
   * The most failures kept at once, 500 unless set. A site's visitors choose the ids, and each new one fails while
   * Drupal is out of reach. The oldest failure is dropped for a new one, and its schema is then read again.
   */
  failureLimit?: number
}

/** The schema hold: the schemas regenerated since the last clear. */
export interface SchemaHold {
  /**
   * Gets the schema regenerated since the last clear.
   *
   * With a prefix, the schema is in that prefix's language. Without one, it is the default language's.
   *
   * @returns The schema, MISSING when Drupal has no such display, or undefined when nothing is held, which is before
   *   any clear.
   */
  get(id: string, prefix?: string): Promise<SchemaData | typeof MISSING | undefined>

  /**
   * Moves the epoch on, so every instance that shares the storage regenerates.
   *
   * It also removes other builds' schemas. A build that was cleared before moves on too, as it may still be running
   * during a deploy.
   */
  clear(): Promise<void>

  /** Reads this build's clear count from storage. It is 0 before the first clear, when nothing is held. */
  epoch(): Promise<number>
}

/** A held schema, the epoch it was generated at, and the Drupal it was read from when the hold was given one. */
interface HeldSchema {
  epoch: number
  schema: SchemaData
  backend?: string
}

/** A generation in flight, which the callers of its schema share. */
interface SharedGeneration {
  request: Promise<SchemaData | typeof MISSING | undefined>
  /** The epoch when the generation started. */
  epoch: Promise<number>
}

/**
 * Creates a hold for the schemas regenerated from Drupal after a Druxt cache clear.
 *
 * Until the first clear for this build, `get()` answers undefined and the build's schemas stand.
 *
 * Each clear moves an epoch in storage, so every instance that shares the storage regenerates on its next request.
 * A schema held from an earlier epoch stays as the fallback if regeneration fails. One read from another Drupal than
 * `backend` gives is neither served nor a fallback.
 *
 * A failed generation stands for `failureMaxAge` seconds, so a failing Drupal is not read again on every request. A
 * clear ends it, any instance's. No more than `failureLimit` failures are kept.
 *
 * This process keeps the generator for each language's URL prefix, and the generations in flight. So concurrent
 * requests for one id share a generation, but a request after a clear shares none from before it. A generation that
 * spans a clear is handed to its callers but not held.
 *
 * @param options - The storage, the build, the generator factory and the error report.
 * @returns The hold.
 */
export const createSchemaHold = ({ storage, buildId, create, backend, onError, failureMaxAge = 0, failureLimit = 500 }: SchemaHoldOptions): SchemaHold => {
  const base = `schema:${buildId}`
  const epochKey = `${base}:epoch`

  // The storage key of a schema. The default language's is under its id, and another language's under its prefix too.
  const key = (id: string, prefix: string) => `${base}:${prefix ? `${prefix}:` : ''}${id}`

  // A generator for each language, by its URL prefix.
  const generators = new Map<string, Promise<SchemaGenerator>>()

  // The stored epoch that this process's generators belong to.
  let seen: number | undefined

  // The generations in flight, by storage key. A clear takes a generation out of here, and it is then not held.
  const pending = new Map<string, SharedGeneration>()

  // Each schema's last failed generation, when it stops standing, and its epoch. They are kept in this process.
  const failures = new Map<string, { error: unknown, until: number, epoch: number }>()

  const readEpoch = async (): Promise<number> => Number(await storage.getItem(epochKey)) || 0

  // Keeps a failure as the newest. The failures that have stopped standing are dropped first, then the oldest, so
  // the map never outgrows its limit however many ids are asked for.
  const keepFailure = (at: string, failure: { error: unknown, until: number, epoch: number }): void => {
    const now = Date.now()
    for (const [held, { until }] of failures) {
      if (until <= now) failures.delete(held)
    }
    failures.delete(at)
    failures.set(at, failure)
    for (const oldest of failures.keys()) {
      if (failures.size <= failureLimit) break
      failures.delete(oldest)
    }
  }

  const useGenerator = (prefix: string): Promise<SchemaGenerator> => {
    if (!generators.has(prefix)) {
      const made = create(prefix)
      generators.set(prefix, made)

      // A generator that could not be made, such as after a failed sign-in, is made again next time.
      made.catch(() => {
        if (generators.get(prefix) === made) generators.delete(prefix)
      })
    }
    return generators.get(prefix)!
  }

  // Moves the epoch on in storage, and removes the other builds' schemas.
  const moveOn = async (): Promise<void> => {
    await storage.setItem(epochKey, (await readEpoch()) + 1)

    // The other builds' schemas are removed one by one, not with `storage.clear()`. A driver may ignore the base and
    // empty everything.
    //
    // Another build's epoch is moved on, not removed. That build may still serve pages during a deploy, and without
    // its epoch it would go back to the schemas it was built with.
    const old = (await storage.getKeys('schema:')).filter((k) => k.split(':')[1] !== buildId)
    await Promise.all(old.map(async (k) => {
      if (/^schema:[^:]+:epoch$/.test(k)) await storage.setItem(k, (Number(await storage.getItem(k)) || 0) + 1)
      else await storage.removeItem(k)
    }))
  }

  // The last clear of this process. The next one waits for it, and reads the epoch it wrote: a storage can take the
  // writes of two that run at once in either order, and a late one would put an older epoch back.
  let last: Promise<void> = Promise.resolve()

  const clear = (): Promise<void> => {
    generators.clear()
    pending.clear()
    failures.clear()
    const done = last.then(moveOn)
    // One that the storage refused is its caller's to try again, and holds up none after it.
    last = done.catch(() => {})
    return done
  }

  const generate = async (id: string, prefix: string, started: Promise<number>, isCurrent: () => boolean): Promise<SchemaData | typeof MISSING | undefined> => {
    const epoch = await started
    if (!epoch) return undefined

    // An entry from an older build is never read. The keys carry the build id, and a clear sweeps older builds.
    //
    // An entry read from another Drupal counts as none. The server may have started with another base URL since.
    const from = backend ? await backend() : ''
    const stored = await storage.getItem<HeldSchema>(key(id, prefix))
    const held = stored && (stored.backend || '') === from ? stored : undefined
    if (held && held.epoch === epoch) return held.schema

    // Another instance cleared, so the generators are dropped. A new generator reads fresh configuration.
    if (epoch !== seen && isCurrent()) {
      generators.clear()
      seen = epoch
    }

    // A failure that still stands answers as it did. Drupal is not read, and the failure is not reported again.
    const failed = failures.get(key(id, prefix))
    if (failed && failed.epoch === epoch && failed.until > Date.now()) {
      if (held) return held.schema
      throw failed.error
    }

    try {
      const schema = await (await useGenerator(prefix)).getSchemaById(id)
      // Another instance may have cleared, and held a newer schema, while this one was generated.
      if (isCurrent() && (await readEpoch()) === epoch) {
        failures.delete(key(id, prefix))
        if (schema) await storage.setItem<HeldSchema>(key(id, prefix), { epoch, schema, ...(from ? { backend: from } : {}) })
        else await storage.removeItem(key(id, prefix))
      }
      return schema || MISSING
    } catch (error) {
      onError?.(id, error)
      if (failureMaxAge && isCurrent()) keepFailure(key(id, prefix), { error, until: Date.now() + failureMaxAge * 1000, epoch })
      if (held) return held.schema
      throw error
    }
  }

  // Starts a generation, for the callers of its schema to share.
  const start = (id: string, prefix: string): SharedGeneration['request'] => {
    const at = key(id, prefix)
    const epoch = readEpoch()
    // The generation rejects with a storage that fails, so its callers hear of it there.
    epoch.catch(() => {})
    const shared: SharedGeneration = {
      epoch,
      request: generate(id, prefix, epoch, () => pending.get(at) === shared).finally(() => {
        if (pending.get(at) === shared) pending.delete(at)
      }),
    }
    pending.set(at, shared)
    return shared.request
  }

  const get = async (id: string, prefix = ''): Promise<SchemaData | typeof MISSING | undefined> => {
    const at = key(id, prefix)
    for (let shared = pending.get(at); shared; shared = pending.get(at)) {
      // Another instance's clear reaches this one only through the storage. A generation from before it is not joined.
      const [now, then] = await Promise.all([readEpoch(), shared.epoch])
      if (now === then) return shared.request
      if (pending.get(at) === shared) pending.delete(at)
    }
    return start(id, prefix)
  }

  return { get, clear, epoch: readEpoch }
}
