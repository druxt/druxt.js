import { describe, expect, it, vi } from 'vitest'
import { createStorage } from 'unstorage'
import { createDruxtConfigHold } from '../../packages/core/src/runtime/server/hold'
import { drupalSettingsStorageKey } from '../../packages/core/src/runtime/utils/drupal-settings'
import type { DruxtConfigHoldOptions } from '../../packages/core/src/runtime/server/hold'

const FORMATS = [{ type: 'date_format--date_format', id: 'f1', attributes: { drupal_internal__id: 'medium', pattern: 'D, m/d/Y - H:i' } }]

// The date format hold's cases, under the generic name: entity holds Drupal's date formats with it, as `date-formats`.
const createDateFormatHold = (options: Omit<DruxtConfigHoldOptions<typeof FORMATS>, 'name'>) => createDruxtConfigHold({ ...options, name: 'date-formats' })

describe('createDruxtConfigHold()', () => {
  it('reads once per language, and serves the held formats after', async () => {
    const storage = createStorage()
    const read = vi.fn(async () => ({ value: FORMATS }))
    const hold = createDateFormatHold({ storage, buildId: 'b1', read })
    expect(await hold.get('en')).toEqual(FORMATS)
    expect(await hold.get('en')).toEqual(FORMATS)
    await hold.get('es')
    expect(read.mock.calls).toEqual([['en'], ['es']])
    expect(await storage.getItem('date-formats:b1:en')).toEqual({ value: FORMATS })
  })

  it('holds the empty key and a key of dashes apart', async () => {
    for (const order of [['', '-', '--'], ['--', '-', '']]) {
      const read = vi.fn(async (key: string) => ({ value: [{ ...FORMATS[0]!, id: `for:${key}` }] }))
      const hold = createDateFormatHold({ storage: createStorage(), buildId: 'b1', read })
      for (const key of order) expect((await hold.get(key))[0]!.id).toBe(`for:${key}`)
      for (const key of order) expect((await hold.get(key))[0]!.id).toBe(`for:${key}`)
      expect(read).toHaveBeenCalledTimes(3)
    }
  })

  // unstorage reads a slash as a colon, and drops a question mark and what follows it.
  it('holds apart keys and build ids that a driver would read as one', async () => {
    const read = vi.fn(async (key: string) => ({ value: [{ ...FORMATS[0]!, id: `for:${key}` }] }))
    const storage = createStorage()
    const hold = createDateFormatHold({ storage, buildId: 'b1', read })
    for (const key of ['olivero/en', 'olivero:en', 'olivero?en', 'olivero']) expect((await hold.get(key))[0]!.id).toBe(`for:${key}`)
    expect(read).toHaveBeenCalledTimes(4)
    const other = createDateFormatHold({ storage, buildId: 'b1:olivero', read })
    expect((await other.get('en'))[0]!.id).toBe('for:en')
    expect(read).toHaveBeenCalledTimes(5)
  })

  // A storage driver can refuse a key with a part of dots alone, as a path would climb with it. unstorage 1.17.6 does.
  it('holds a key and a build id of dots alone, under a part no driver reads as a path', async () => {
    const storage = createStorage()
    const read = vi.fn(async (key: string) => ({ value: [{ ...FORMATS[0]!, id: `for:${key}` }] }))
    const hold = createDateFormatHold({ storage, buildId: '..', read })
    for (const key of ['.', '..', '%2E']) {
      expect((await hold.get(key))[0]!.id).toBe(`for:${key}`)
      expect((await hold.get(key))[0]!.id).toBe(`for:${key}`)
    }
    // Each is held apart, and read once.
    expect(read).toHaveBeenCalledTimes(3)
    for (const stored of await storage.getKeys()) expect(stored.split(':').filter((segment) => /^\.+$/.test(segment)), stored).toEqual([])
  })

  it('refuses a name that would reach past its own entries', () => {
    for (const name of ['?', 'a?b', 'a b', '*', '', '.', '..']) {
      expect(() => createDruxtConfigHold({ storage: createStorage(), buildId: 'b1', name, read: async () => ({ value: [] }) }), name).toThrow(TypeError)
    }
    expect(() => createDruxtConfigHold({ storage: createStorage(), buildId: 'b1', name: 'date-formats_2.x', read: async () => ({ value: [] }) })).not.toThrow()
  })

  // Druxt keeps Drupal's settings in the same storage, under `settings:` and `decoupled-settings:`. A hold of either
  // name would sweep them on its clear.
  it('refuses a name Druxt keeps its own entries under, and leaves those entries', async () => {
    const storage = createStorage()
    const key = drupalSettingsStorageKey('default')
    await storage.setItem(key, { public: { siteUrl: 'https://site.test' } })
    for (const name of [key.split(':')[0]!, 'decoupled-settings']) {
      expect(() => createDruxtConfigHold({ storage, buildId: 'b1', name, read: async () => ({ value: [] }) }), name).toThrow(TypeError)
    }
    expect(await storage.getItem(key)).toEqual({ public: { siteUrl: 'https://site.test' } })
    // A name that only starts like one of them is another hold's.
    expect(() => createDruxtConfigHold({ storage, buildId: 'b1', name: 'settings-menu', read: async () => ({ value: [] }) })).not.toThrow()
  })

  it('shares one read between concurrent renders', async () => {
    const read = vi.fn(async () => ({ value: FORMATS }))
    const hold = createDateFormatHold({ storage: createStorage(), buildId: 'b1', read })
    await Promise.all([hold.get('en'), hold.get('en'), hold.get('en')])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('reads again after a clear, and sweeps every build\'s formats', async () => {
    const storage = createStorage()
    await storage.setItem('date-formats:old:en', [])
    await storage.setItem('schema:b1:epoch', 1)
    const read = vi.fn(async () => ({ value: FORMATS }))
    const hold = createDateFormatHold({ storage, buildId: 'b1', read })
    await hold.get('en')
    await hold.clear()
    expect(await storage.getKeys('date-formats:')).toEqual([])
    expect(await storage.getItem('schema:b1:epoch')).toBe(1)
    await hold.get('en')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('holds no failed read, and no read that spans a clear', async () => {
    const storage = createStorage()
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockRejectedValueOnce(new Error('503'))
    const hold = createDateFormatHold({ storage, buildId: 'b1', read })
    await expect(hold.get('en')).rejects.toThrow('503')
    expect(await storage.getItem('date-formats:b1:en')).toBeNull()

    let finish: (read: { value: typeof FORMATS }) => void = () => {}
    read.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const spanning = hold.get('en')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await hold.clear()
    finish({ value: FORMATS })
    expect(await spanning).toEqual(FORMATS)
    expect(await storage.getItem('date-formats:b1:en')).toBeNull()
  })

  // Two instances of a site share one storage. Drupal's clear reaches one of them.
  it('reads again after another instance cleared, though a read from before the clear was stored after it', async () => {
    const storage = createStorage()
    const stale = [{ ...FORMATS[0]!, id: 'stale' }]
    let finish: (read: { value: typeof FORMATS }) => void = () => {}
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve })).mockResolvedValue({ value: FORMATS })
    const reader = createDateFormatHold({ storage, buildId: 'b1', read })
    const cleared = createDateFormatHold({ storage, buildId: 'b1', read: async () => ({ value: FORMATS }) })
    const spanning = reader.get('en')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    await cleared.clear()
    finish({ value: stale })
    expect(await spanning).toEqual(stale)
    expect(await cleared.get('en')).toEqual(FORMATS)
    expect(await reader.get('en')).toEqual(FORMATS)
    // What was read since the clear is held as before.
    await reader.get('en')
    expect(read.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('reads again after another instance cleared, though its own read from before the clear is still running', async () => {
    const storage = createStorage()
    const stale = [{ ...FORMATS[0]!, id: 'stale' }]
    let finish: (read: { value: typeof FORMATS }) => void = () => {}
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve })).mockResolvedValue({ value: FORMATS })
    const reader = createDateFormatHold({ storage, buildId: 'b1', read })
    const other = createDateFormatHold({ storage, buildId: 'b1', read: async () => ({ value: FORMATS }) })
    const spanning = reader.get('en')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    await other.clear()
    // Callers since the clear share one read of their own, and wait for nothing from before it.
    expect(await Promise.all([reader.get('en'), reader.get('en')])).toEqual([FORMATS, FORMATS])
    expect(read).toHaveBeenCalledTimes(2)
    finish({ value: stale })
    expect(await spanning).toEqual(stale)
    expect(await reader.get('en')).toEqual(FORMATS)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('reads again after another instance cleared, though a failure from before the clear still stands here', async () => {
    const storage = createStorage()
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockRejectedValueOnce(new Error('503')).mockResolvedValue({ value: FORMATS })
    const reader = createDateFormatHold({ storage, buildId: 'b1', read, failureMaxAge: 60 })
    const other = createDateFormatHold({ storage, buildId: 'b1', read: async () => ({ value: FORMATS }) })
    await expect(reader.get('en')).rejects.toThrow('503')
    await other.clear()
    expect(await reader.get('en')).toEqual(FORMATS)
  })

  it('keeps no failure for a read that another instance\'s clear overtook', async () => {
    const storage = createStorage()
    let fail: (error: Error) => void = () => {}
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockImplementationOnce(() => new Promise((_, reject) => { fail = reject })).mockResolvedValue({ value: FORMATS })
    const reader = createDateFormatHold({ storage, buildId: 'b1', read, failureMaxAge: 60 })
    const other = createDateFormatHold({ storage, buildId: 'b1', read: async () => ({ value: FORMATS }) })
    const spanning = reader.get('en')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    await other.clear()
    fail(new Error('503'))
    await expect(spanning).rejects.toThrow('503')
    expect(await reader.get('en')).toEqual(FORMATS)
  })

  it('reads again after a clear, though the driver was still writing an entry from before it', async () => {
    const storage = createStorage()
    const setItem = storage.setItem.bind(storage)
    let write: () => void = () => {}
    vi.spyOn(storage, 'setItem').mockImplementationOnce((...args: Parameters<typeof setItem>) => new Promise((resolve) => { write = () => resolve(setItem(...args)) }))
    const stale = [{ ...FORMATS[0]!, id: 'stale' }]
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockResolvedValueOnce({ value: stale }).mockResolvedValue({ value: FORMATS })
    const hold = createDateFormatHold({ storage, buildId: 'b1', read })
    const first = hold.get('en')
    await vi.waitFor(() => expect(storage.setItem).toHaveBeenCalledTimes(1))
    await hold.clear()
    write()
    await first
    expect(await hold.get('en')).toEqual(FORMATS)
  })

  it('keys a language prefix left empty', async () => {
    const storage = createStorage()
    const hold = createDateFormatHold({ storage, buildId: 'b1', read: async () => ({ value: FORMATS }) })
    await hold.get()
    expect(await storage.getKeys('date-formats:')).toEqual(['date-formats:b1:-'])
  })

  it('holds a read with a maxAge only that long, then reads again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-10-18T00:00:00Z'))
      const read = vi.fn(async () => ({ value: FORMATS, maxAge: 60 }))
      const hold = createDateFormatHold({ storage: createStorage(), buildId: 'b1', read })
      await hold.get('en')
      vi.setSystemTime(new Date('2026-10-18T00:00:59Z'))
      await hold.get('en')
      expect(read).toHaveBeenCalledTimes(1)
      vi.setSystemTime(new Date('2026-10-18T00:01:01Z'))
      await hold.get('en')
      expect(read).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets a failed read stand for failureMaxAge, so a failing Drupal is read once per window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-10-18T00:00:00Z'))
      const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockRejectedValue(new Error('503'))
      const hold = createDateFormatHold({ storage: createStorage(), buildId: 'b1', read, failureMaxAge: 60 })
      for (let i = 0; i < 3; i++) await expect(hold.get('en')).rejects.toThrow('503')
      expect(read).toHaveBeenCalledTimes(1)
      // Another prefix has its own window.
      await expect(hold.get('es')).rejects.toThrow('503')
      expect(read).toHaveBeenCalledTimes(2)

      vi.setSystemTime(new Date('2026-10-18T00:01:01Z'))
      read.mockResolvedValueOnce({ value: FORMATS })
      expect(await hold.get('en')).toEqual(FORMATS)
      expect(read).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops a standing failure on a clear', async () => {
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>().mockRejectedValueOnce(new Error('503')).mockResolvedValue({ value: FORMATS })
    const hold = createDateFormatHold({ storage: createStorage(), buildId: 'b1', read, failureMaxAge: 60 })
    await expect(hold.get('en')).rejects.toThrow('503')
    await hold.clear()
    expect(await hold.get('en')).toEqual(FORMATS)
  })

  // A read from before a clear answers late. It must not undo what a read since the clear found.
  it('keeps a failure since a clear standing when a read from before the clear answers', async () => {
    let finish: (read: { value: typeof FORMATS }) => void = () => {}
    const read = vi.fn<(prefix: string) => Promise<{ value: typeof FORMATS }>>()
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValue({ value: FORMATS })
    const hold = createDateFormatHold({ storage: createStorage(), buildId: 'b1', read, failureMaxAge: 60 })
    const spanning = hold.get('en')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await hold.clear()
    await expect(hold.get('en')).rejects.toThrow('503')
    finish({ value: FORMATS })
    expect(await spanning).toEqual(FORMATS)
    await expect(hold.get('en')).rejects.toThrow('503')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('keeps two named holds apart on one storage, and clears only its own', async () => {
    const storage = createStorage()
    const formats = createDateFormatHold({ storage, buildId: 'b1', read: async () => ({ value: FORMATS }) })
    const blocks = createDruxtConfigHold<string[]>({ storage, buildId: 'b1', name: 'blocks', read: async (key) => ({ value: [key] }) })
    await formats.get('en')
    expect(await blocks.get('olivero:en')).toEqual(['olivero:en'])
    expect((await storage.getKeys()).sort()).toEqual(['blocks:b1:olivero%3Aen', 'date-formats:b1:en'])
    await blocks.clear()
    expect((await storage.getKeys()).sort()).toEqual(['cleared:blocks', 'date-formats:b1:en'])
  })

  it('reads again over a stored entry that holds no value', async () => {
    const storage = createStorage()
    await storage.setItem('date-formats:b1:en', { formats: FORMATS })
    const read = vi.fn(async () => ({ value: FORMATS }))
    expect(await createDateFormatHold({ storage, buildId: 'b1', read }).get('en')).toEqual(FORMATS)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('throws a TypeError naming an empty name, or one with a colon', () => {
    const options = { storage: createStorage(), buildId: 'b1', read: async () => ({ value: FORMATS }) }
    expect(() => createDruxtConfigHold({ ...options, name: '' })).toThrow(TypeError)
    expect(() => createDruxtConfigHold({ ...options, name: '' })).toThrow(/name/)
    expect(() => createDruxtConfigHold({ ...options, name: 'a:b' })).toThrow(TypeError)
    expect(() => createDruxtConfigHold({ ...options, name: 'a/b' })).toThrow(TypeError)
  })

  it('holds a read of undefined as null, so a JSON driver keeps the entry and it is not read again', async () => {
    const storage = createStorage()
    const read = vi.fn(async () => ({ value: undefined as string[] | undefined }))
    const hold = createDruxtConfigHold({ storage, buildId: 'b1', name: 'blocks', read })
    expect(await hold.get('olivero')).toBeNull()
    expect(await storage.getItem('blocks:b1:olivero')).toEqual({ value: null })
    expect(await hold.get('olivero')).toBeNull()
    expect(read).toHaveBeenCalledTimes(1)
  })
})
