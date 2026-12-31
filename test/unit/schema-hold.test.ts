// cspell:ignore Bdrupal Bentity Bbundle (percent-encoded brackets in the route keys)
import { describe, expect, it, vi } from 'vitest'
import { createStorage } from 'unstorage'
import type { Storage } from 'unstorage'
import { DruxtClient } from '../../packages/client/src'
import { DruxtSchema } from '../../packages/schema/src/runtime/generator'
import { MISSING, createSchemaHold } from '../../packages/schema/src/runtime/server/hold'
import { BASE_URL, display, displays, drupal, index } from './fake-drupal'

// A generator that has only getSchemaById(), the one method the hold calls.
const generator = (getSchemaById: (id: string) => Promise<unknown>) => vi.fn(async () => ({ getSchemaById }) as never)
const ID = 'node--page--default--view'

describe('createSchemaHold()', () => {
  it('answers undefined, meaning the build, until a clear, without generating', async () => {
    const getSchemaById = vi.fn(async (id: string) => ({ id }))
    const create = generator(getSchemaById)
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create })
    expect(await hold.get(ID)).toBeUndefined()
    expect(create).not.toHaveBeenCalled()
    expect(getSchemaById).not.toHaveBeenCalled()
  })

  it('generates after a clear, holds the schema with the epoch, and serves it until the next clear', async () => {
    const storage = createStorage()
    const getSchemaById = vi.fn(async (id: string) => ({ id }))
    const create = generator(getSchemaById)
    const hold = createSchemaHold({ storage, buildId: 'b1', create })

    await hold.clear()
    expect(await hold.get(ID)).toEqual({ id: ID })
    expect(await storage.getItem('schema:b1:epoch')).toBe(1)
    expect(await storage.getItem(`schema:b1:${ID}`)).toEqual({ epoch: 1, schema: { id: ID } })
    await hold.get(ID)
    expect(getSchemaById).toHaveBeenCalledTimes(1)

    await hold.clear()
    await hold.get(ID)
    expect(await storage.getItem('schema:b1:epoch')).toBe(2)
    expect(getSchemaById).toHaveBeenCalledTimes(2)
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('generates and holds a language\'s schema apart, through a generator for its prefix', async () => {
    const storage = createStorage()
    const create = vi.fn(async (prefix?: string) => ({ getSchemaById: async (id: string) => ({ id, prefix: prefix || null }) }) as never)
    const hold = createSchemaHold({ storage, buildId: 'b1', create })
    await hold.clear()
    expect(await hold.get(ID)).toEqual({ id: ID, prefix: null })
    expect(await hold.get(ID, 'es')).toEqual({ id: ID, prefix: 'es' })
    expect(create.mock.calls).toEqual([[''], ['es']])
    expect(await storage.getItem(`schema:b1:${ID}`)).toEqual({ epoch: 1, schema: { id: ID, prefix: null } })
    expect(await storage.getItem(`schema:b1:es:${ID}`)).toEqual({ epoch: 1, schema: { id: ID, prefix: 'es' } })
    // Held, so neither language generates again.
    await hold.get(ID, 'es')
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('reports 0 before any clear, and the count after', async () => {
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(async (id: string) => ({ id })) })
    expect(await hold.epoch()).toBe(0)
    await hold.clear()
    await hold.clear()
    expect(await hold.epoch()).toBe(2)
  })

  it('regenerates with a fresh generator when another instance on the same storage clears', async () => {
    const storage = createStorage()
    const create = generator(async (id: string) => ({ id }))
    const hold = createSchemaHold({ storage, buildId: 'b1', create })
    const other = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: 'other' })) })

    await hold.clear()
    await hold.get(ID)
    expect(create).toHaveBeenCalledTimes(1)

    await other.clear()
    expect(await hold.get(ID)).toEqual({ id: ID })
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('serves a schema another instance held in shared storage at this epoch', async () => {
    const storage = createStorage()
    await storage.setItem('schema:b1:epoch', 3)
    await storage.setItem(`schema:b1:${ID}`, { epoch: 3, schema: { id: 'held elsewhere' } })
    const getSchemaById = vi.fn(async () => ({ id: 'generated' }))
    expect(await createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById) }).get(ID)).toEqual({ id: 'held elsewhere' })
    expect(getSchemaById).not.toHaveBeenCalled()
  })

  it('keeps the held schema when a regeneration after a clear fails', async () => {
    const storage = createStorage()
    const getSchemaById = vi.fn()
      .mockResolvedValueOnce({ id: 'before' })
      .mockRejectedValueOnce(new Error('Drupal is down'))
      .mockResolvedValueOnce({ id: 'after' })
    const onError = vi.fn()
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById), onError })

    await hold.clear()
    expect(await hold.get(ID)).toEqual({ id: 'before' })
    await hold.clear()
    expect(await hold.get(ID)).toEqual({ id: 'before' })
    expect(onError).toHaveBeenCalledWith(ID, expect.objectContaining({ message: 'Drupal is down' }))
    // Still stale, so the next request tries again.
    expect(await hold.get(ID)).toEqual({ id: 'after' })
  })

  it('lets a failed generation stand for failureMaxAge, so a failing Drupal is not read on every request', async () => {
    vi.useFakeTimers()
    try {
      const getSchemaById = vi.fn()
        .mockResolvedValueOnce({ id: 'before' })
        .mockRejectedValueOnce(new Error('Drupal is down'))
        .mockResolvedValueOnce({ id: 'after' })
      const onError = vi.fn()
      const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(getSchemaById), onError, failureMaxAge: 60 })
      await hold.clear()
      expect(await hold.get(ID)).toEqual({ id: 'before' })
      await hold.clear()
      // The failure, then two requests it stands for: the held schema each time, and one read of Drupal, reported once.
      expect(await hold.get(ID)).toEqual({ id: 'before' })
      expect(await hold.get(ID)).toEqual({ id: 'before' })
      expect(await hold.get(ID)).toEqual({ id: 'before' })
      expect(getSchemaById).toHaveBeenCalledTimes(2)
      expect(onError).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(60_000)
      expect(await hold.get(ID)).toEqual({ id: 'after' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('rethrows a standing failure when nothing is held, and reads again after a clear', async () => {
    const getSchemaById = vi.fn().mockRejectedValueOnce(new Error('Drupal is down')).mockResolvedValueOnce({ id: 'after' })
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(getSchemaById), failureMaxAge: 60 })
    await hold.clear()
    await expect(hold.get(ID)).rejects.toThrow('Drupal is down')
    await expect(hold.get(ID)).rejects.toThrow('Drupal is down')
    expect(getSchemaById).toHaveBeenCalledTimes(1)
    await hold.clear()
    expect(await hold.get(ID)).toEqual({ id: 'after' })
  })

  it('rethrows a failed generation when nothing is held', async () => {
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(async () => { throw new Error('Drupal is down') }) })
    await hold.clear()
    await expect(hold.get(ID)).rejects.toThrow('Drupal is down')
  })

  it('retries a generator that could not be made', async () => {
    const create = vi.fn()
      .mockRejectedValueOnce(new Error('sign-in failed'))
      .mockResolvedValueOnce({ getSchemaById: async () => ({ id: 'signed in' }) })
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create })
    await hold.clear()
    await expect(hold.get(ID)).rejects.toThrow('sign-in failed')
    expect(await hold.get(ID)).toEqual({ id: 'signed in' })
  })

  it('removes the held schema when Drupal no longer has the display', async () => {
    const storage = createStorage()
    const getSchemaById = vi.fn().mockResolvedValueOnce({ id: 'held' }).mockResolvedValueOnce(undefined)
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById) })
    await hold.clear()
    await hold.get(ID)
    await hold.clear()
    expect(await hold.get(ID)).toBe(MISSING)
    expect(await storage.hasItem(`schema:b1:${ID}`)).toBe(false)
  })

  it('tells a display Drupal does not have apart from nothing held', async () => {
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(async () => undefined) })
    expect(await hold.get('node--article--default--view')).toBeUndefined()
    await hold.clear()
    expect(await hold.get('node--article--invented--view')).toBe(MISSING)
  })

  it('shares one generation between concurrent calls', async () => {
    let resolve!: (value: unknown) => void
    const getSchemaById = vi.fn(() => new Promise((r) => { resolve = r }))
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(getSchemaById) })
    await hold.clear()

    const calls = [hold.get(ID), hold.get(ID)]
    await vi.waitFor(() => expect(getSchemaById).toHaveBeenCalled())
    resolve({ id: 'shared' })
    expect(await Promise.all(calls)).toEqual([{ id: 'shared' }, { id: 'shared' }])
    expect(getSchemaById).toHaveBeenCalledTimes(1)
  })

  it('generates again after another instance cleared, though a failure from before the clear still stands here', async () => {
    const storage = createStorage()
    const getSchemaById = vi.fn().mockRejectedValueOnce(new Error('Drupal is down')).mockResolvedValue({ id: 'after' })
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById), failureMaxAge: 60 })
    const other = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: 'other' })) })
    await hold.clear()
    await expect(hold.get(ID)).rejects.toThrow('Drupal is down')
    await other.clear()
    expect(await hold.get(ID)).toEqual({ id: 'after' })
  })

  it('generates again after another instance cleared, though its own generation from before the clear is still running', async () => {
    const storage = createStorage()
    let resolve!: (value: unknown) => void
    const getSchemaById = vi.fn().mockImplementationOnce(() => new Promise((r) => { resolve = r })).mockResolvedValue({ id: 'fresh' })
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById) })
    const other = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: 'other' })) })
    await hold.clear()
    const spanning = hold.get(ID)
    await vi.waitFor(() => expect(getSchemaById).toHaveBeenCalledTimes(1))
    await other.clear()
    // Callers since the clear share one generation of their own, and wait for nothing from before it.
    expect(await Promise.all([hold.get(ID), hold.get(ID)])).toEqual([{ id: 'fresh' }, { id: 'fresh' }])
    expect(getSchemaById).toHaveBeenCalledTimes(2)
    // The one from before the clear goes to its own caller, and does not replace what is held.
    resolve({ id: 'stale' })
    expect(await spanning).toEqual({ id: 'stale' })
    expect(await hold.get(ID)).toEqual({ id: 'fresh' })
    expect(getSchemaById).toHaveBeenCalledTimes(2)
  })

  // A storage over a network can take one write later than the next. Two clears that ran at once both wrote the count
  // after the one they read, so a late one put it back under a clear that came after them.
  it('counts each of its clears in turn, so a late write never brings back schemas from before a clear', async () => {
    const storage = createStorage()
    const setItem = storage.setItem.bind(storage)
    const writes: Array<() => Promise<void>> = []
    vi.spyOn(storage, 'setItem').mockImplementation(((key: string, value: never) => key.endsWith(':epoch')
      ? new Promise<void>((resolve, reject) => { writes.push(() => setItem(key, value).then(resolve, reject)) })
      : setItem(key, value)) as never)
    let drupal = 'before'
    const hold = createSchemaHold({ storage, buildId: 'b1', create: async () => ({ getSchemaById: async (id: string) => ({ id, drupal }) }) as never })

    const clears = [hold.clear(), hold.clear()]
    await vi.waitFor(() => expect(writes.length).toBeGreaterThan(0))
    await writes.shift()!()
    expect(await hold.get(ID)).toEqual({ id: ID, drupal: 'before' })
    drupal = 'after'
    clears.push(hold.clear())
    // Of the writes that are out at once, the newest lands first.
    const idle = () => new Promise((resolve) => { setTimeout(resolve, 5) })
    for (await idle(); writes.length; await idle()) await writes.pop()!()
    await Promise.all(clears)
    expect(await hold.get(ID)).toEqual({ id: ID, drupal: 'after' })
  })

  it('clears again after a clear that the storage refused', async () => {
    const storage = createStorage()
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(async (id: string) => ({ id })) })
    vi.spyOn(storage, 'setItem').mockRejectedValueOnce(new Error('refused'))
    const [refused, taken] = await Promise.allSettled([hold.clear(), hold.clear()])
    expect(refused.status).toBe('rejected')
    expect(taken.status).toBe('fulfilled')
    expect(await hold.epoch()).toBe(1)
  })

  it('returns a schema generated across a clear to its callers, but does not hold it', async () => {
    let resolve!: (value: unknown) => void
    const getSchemaById = vi.fn(() => new Promise((r) => { resolve = r }))
    const storage = createStorage()
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById) })
    await hold.clear()

    const call = hold.get(ID)
    await vi.waitFor(() => expect(getSchemaById).toHaveBeenCalled())
    await hold.clear()
    resolve({ id: 'stale' })
    expect(await call).toEqual({ id: 'stale' })
    expect(await storage.hasItem(`schema:b1:${ID}`)).toBe(false)

    getSchemaById.mockImplementation(async () => ({ id: 'fresh' }))
    expect(await hold.get(ID)).toEqual({ id: 'fresh' })
  })

  it('does not hold a generation whose held-schema read spanned a clear', async () => {
    const storage = createStorage()
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const getItem = storage.getItem.bind(storage)
    let reading = false
    const slow: Storage = Object.assign(Object.create(storage), {
      getItem: async (key: string) => {
        if (key === `schema:b1:${ID}`) {
          reading = true
          await gate
        }
        return getItem(key)
      },
    })
    const hold = createSchemaHold({ storage: slow, buildId: 'b1', create: generator(async () => ({ id: 'stale' })) })
    await hold.clear()

    const call = hold.get(ID)
    await vi.waitFor(() => expect(reading).toBe(true))
    await hold.clear()
    release()
    expect(await call).toEqual({ id: 'stale' })
    expect(await storage.hasItem(`schema:b1:${ID}`)).toBe(false)
  })

  it('does not write a generation over the schema another instance generated after a clear', async () => {
    const storage = createStorage()
    let answer: (value: unknown) => void = () => {}
    const slow = createSchemaHold({ storage, buildId: 'b1', create: generator(() => new Promise((resolve) => { answer = resolve })) })
    const other = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: 'new' })) })
    await other.clear()
    const request = slow.get(ID)
    await vi.waitFor(() => expect(answer.name).not.toBe('answer'))
    await other.clear()
    expect(await other.get(ID)).toEqual({ id: 'new' })
    answer({ id: 'old' })
    expect(await request).toEqual({ id: 'old' })
    expect(await storage.getItem(`schema:b1:${ID}`)).toEqual({ epoch: 2, schema: { id: 'new' } })
  })

  it('ignores another build\'s schemas, and a clear sweeps them', async () => {
    const storage = createStorage()
    await storage.setItem('schema:b0:epoch', 4)
    await storage.setItem(`schema:b0:${ID}`, { epoch: 4, schema: { id: 'old build' } })
    const hold = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: 'new' })) })

    expect(await hold.get(ID)).toBeUndefined()
    await hold.clear()
    expect(await hold.get(ID)).toEqual({ id: 'new' })
    expect((await storage.getKeys('schema:')).sort()).toEqual(['schema:b0:epoch', 'schema:b1:epoch', `schema:b1:${ID}`])
  })

  // During a rolling deploy, two builds run on one storage, and either may get the clear.
  it('moves another build on with a clear, so it generates again and never goes back to its built schemas', async () => {
    const storage = createStorage()
    let version = 1
    const old = createSchemaHold({ storage, buildId: 'b0', create: generator(async () => ({ id: 'old' })) })
    const next = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: `new ${version}` })) })
    await next.clear()
    expect(await next.get(ID)).toEqual({ id: 'new 1' })
    version = 2
    await old.clear()
    expect(await next.epoch()).toBe(2)
    expect(await next.get(ID)).toEqual({ id: 'new 2' })
  })

  it('leaves a build that was never cleared on its built schemas', async () => {
    const storage = createStorage()
    const next = createSchemaHold({ storage, buildId: 'b1', create: generator(async () => ({ id: 'new' })) })
    await createSchemaHold({ storage, buildId: 'b0', create: generator(async () => ({ id: 'old' })) }).clear()
    expect(await next.get(ID)).toBeUndefined()
    expect(await next.epoch()).toBe(0)
  })

  // A site's visitors choose the ids the route is asked for, and while Drupal is down each new one fails.
  it('keeps no more failures than its limit, the newest ones, and reads again for one it dropped', async () => {
    const getSchemaById = vi.fn(async () => { throw new Error('Drupal is down') })
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(getSchemaById), failureMaxAge: 60, failureLimit: 2 })
    await hold.clear()
    const ids = ['node--a--default--view', 'node--b--default--view', 'node--c--default--view']
    for (const id of ids) await expect(hold.get(id)).rejects.toThrow('Drupal is down')
    expect(getSchemaById).toHaveBeenCalledTimes(3)

    // The two newest failures stand, so neither reads Drupal. The oldest was dropped for the third.
    await expect(hold.get(ids[2]!)).rejects.toThrow('Drupal is down')
    await expect(hold.get(ids[1]!)).rejects.toThrow('Drupal is down')
    expect(getSchemaById).toHaveBeenCalledTimes(3)
    await expect(hold.get(ids[0]!)).rejects.toThrow('Drupal is down')
    expect(getSchemaById).toHaveBeenCalledTimes(4)
  })

  it('drops the failures that have stopped standing when it keeps a new one', async () => {
    vi.useFakeTimers()
    try {
      const getSchemaById = vi.fn(async () => { throw new Error('Drupal is down') })
      const hold = createSchemaHold({ storage: createStorage(), buildId: 'b1', create: generator(getSchemaById), failureMaxAge: 60, failureLimit: 2 })
      await hold.clear()
      await expect(hold.get('node--a--default--view')).rejects.toThrow()
      await expect(hold.get('node--b--default--view')).rejects.toThrow()
      vi.advanceTimersByTime(61_000)
      // Both have stopped standing, so the third takes no standing failure's place.
      await expect(hold.get('node--c--default--view')).rejects.toThrow()
      await expect(hold.get('node--d--default--view')).rejects.toThrow()
      expect(getSchemaById).toHaveBeenCalledTimes(4)
      await expect(hold.get('node--c--default--view')).rejects.toThrow()
      expect(getSchemaById).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  // A server can start with another base URL on the storage it had before, and later with the first one again.
  it('never serves a schema that was read from another Drupal, as current or as the fallback', async () => {
    const storage = createStorage()
    const reading = (backend: string, getSchemaById: (id: string) => Promise<unknown>) => createSchemaHold({ storage, buildId: 'b1', create: generator(getSchemaById), backend: async () => backend })

    const moved = reading('https://b.test', async (id) => ({ id, from: 'b' }))
    await moved.clear()
    expect(await moved.get(ID)).toEqual({ id: ID, from: 'b' })

    // The same build starts on the Drupal it was built from. Nothing cleared, so the epoch is the same.
    const back = reading('https://a.test', async (id) => ({ id, from: 'a' }))
    expect(await back.get(ID)).toEqual({ id: ID, from: 'a' })
    expect(await storage.getItem(`schema:b1:${ID}`)).toEqual({ epoch: 1, schema: { id: ID, from: 'a' }, backend: 'https://a.test' })

    // On the other Drupal again, which cannot be read. The schema held from the first is not its fallback.
    const down = reading('https://b.test', async () => { throw new Error('offline') })
    await down.clear()
    await expect(down.get(ID)).rejects.toThrow('offline')
  })
})

// 1.x's `createSchemaRefresh()` gave a server that Nuxt does not run its own regenerated schemas. On 2.x such a server
// makes the hold, and gives it the generator class to generate with.
describe('createSchemaHold() with the DruxtSchema generator', () => {
  it('stores what the generator regenerates after each clear, and knows a display Drupal lacks', async () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id': displays('view', [display('node', 'article', 'default')]),
      'GET /jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default': displays('view', [display('node', 'article', 'default')]),
      'GET /jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article': { data: [] },
    })
    const druxtClient = new DruxtClient(BASE_URL, { fetch, cache: false })
    const hold = createSchemaHold({ storage: createStorage(), buildId: 'own-server', create: async (prefix) => new DruxtSchema(BASE_URL, { druxtClient, prefix }) })
    const id = 'node--article--default--view'
    const generations = () => calls.filter((call) => call.url.includes('filter%5Bdrupal_internal__id%5D')).length

    // Until the first clear nothing is generated, where 1.x generated on first use.
    expect(await hold.get(id)).toBeUndefined()
    expect(calls).toEqual([])

    await hold.clear()
    expect(await hold.get(id)).toMatchObject({ id, resourceType: 'node--article' })
    await hold.get(id)
    expect(generations()).toBe(1)

    await hold.clear()
    expect(await hold.get(id)).toMatchObject({ id })
    expect(generations()).toBe(2)
    expect(await hold.get('node--article--teaser--view')).toBe(MISSING)
  })
})

