import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDruxtAnonymousClient, useDruxtServerClient } from '@druxt/core/server'
import { drupal, index } from '../unit/fake-drupal'

afterEach(() => vi.restoreAllMocks())

// The schema hold, the date format hold and module config reads run on the server's clients.
describe('the server\'s clients, in development', () => {
  it('warn once per resource type when Drupal omits resources from a read', async () => {
    const omitted = { data: [], meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: {} } } }
    vi.stubGlobal('fetch', drupal({ 'GET /jsonapi': index('', ['view--view', 'block--block']), 'GET /jsonapi/view/view': omitted, 'GET /jsonapi/block/block': omitted }).fetch)
    const warnings: string[] = []
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => { warnings.push(args.join(' ')) })
    const server = await useDruxtServerClient()
    const anonymous = await useDruxtAnonymousClient()
    expect(server.options.warnOmitted).toBe(true)
    expect(anonymous.options.warnOmitted).toBe(true)
    await server.getCollection('view--view')
    await anonymous.getCollection('block--block')
    expect(warnings.filter((line) => line.includes('DRUXT_E01001') && line.includes('view--view'))).toHaveLength(1)
    expect(warnings.filter((line) => line.includes('DRUXT_E01001') && line.includes('block--block'))).toHaveLength(1)
  })
})

describe('useDruxtServerClient(), with a signal', () => {
  it('ends its sign-in and its reads with the signal, and leaves the shared client\'s alone', async () => {
    const signals: Array<AbortSignal | null | undefined> = []
    vi.stubGlobal('fetch', vi.fn((_input: string, init?: RequestInit) => {
      signals.push(init?.signal)
      return new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)) })
    }))
    vi.stubEnv('DRUXT_BUILD_CLIENT_ID', 'build')
    vi.stubEnv('DRUXT_BUILD_CLIENT_SECRET', 'secret')
    const limit = new AbortController()
    const own = useDruxtServerClient(undefined, limit.signal)
    void useDruxtServerClient()
    await vi.waitFor(() => expect(signals).toHaveLength(2))
    vi.unstubAllEnvs()
    const reader = await useDruxtServerClient(undefined, limit.signal)
    const read = reader.get('/jsonapi/decoupled/settings')
    await vi.waitFor(() => expect(signals).toHaveLength(3))
    expect(signals).toEqual([limit.signal, undefined, limit.signal])
    limit.abort()
    await expect(own).rejects.toThrow()
    await expect(read).rejects.toThrow()
    vi.unstubAllGlobals()
  })
})
