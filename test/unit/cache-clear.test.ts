import { afterEach, describe, expect, it, vi } from 'vitest'

const order = vi.hoisted(() => [] as string[])
const cache = vi.hoisted(() => ({ secret: 'secret' as string | undefined }))
// Nitro's hooks, as Nitro makes them. Each test's listeners for `druxt:cache:clear` are the modules' holds.
const nitro = vi.hoisted(() => ({ listeners: [] as Array<() => Promise<void> | void> }))

vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ druxt: { cache: { secret: cache.secret } } }) }))
vi.mock('nitropack/runtime', () => ({
  // `callHookWith()` hands the caller the hook's listeners, as Nitro's hooks do.
  useNitroApp: () => ({
    hooks: {
      callHookWith: (caller: (hooks: Array<() => Promise<void> | void>, args: unknown[]) => unknown, name: string) =>
        caller(name === 'druxt:cache:clear' ? [() => { order.push('callHook:druxt:cache:clear') }, ...nitro.listeners] : [], []),
    },
  }),
}))
vi.mock('@druxt/client', () => ({ clearHttpCache: () => order.push('clearHttpCache') }))
vi.mock('../../packages/core/src/runtime/server/signIn', () => ({ clearServerClients: async () => { order.push('clearServerClients') } }))

afterEach(() => {
  cache.secret = 'secret'
  nitro.listeners = []
})

describe('POST /api/_druxt/cache/clear', () => {
  it('resets the process cache, then the server clients, then tells the modules', async () => {
    const { default: handler } = await import('../../packages/core/src/runtime/server/routes/cacheClear')
    const event = { method: 'POST', node: { req: { headers: { 'x-druxt-secret': 'secret' } }, res: { statusCode: 200, setHeader: () => {} } } }
    await (handler as unknown as (e: unknown) => Promise<unknown>)(event)
    expect(order).toEqual(['clearHttpCache', 'clearServerClients', 'callHook:druxt:cache:clear'])
  })

  it('answers 405 with an Allow header to any other method, and clears nothing', async () => {
    const { default: handler } = await import('../../packages/core/src/runtime/server/routes/cacheClear')
    for (const method of ['GET', 'PUT', 'DELETE']) {
      order.length = 0
      const headers: Record<string, string> = {}
      const res = { statusCode: 200, setHeader: (name: string, value: string) => { headers[name.toLowerCase()] = value } }
      const event = { method, node: { req: { headers: { 'x-druxt-secret': 'secret' } }, res } }
      await (handler as unknown as (e: unknown) => Promise<unknown>)(event)
      expect(res.statusCode, method).toBe(405)
      expect(headers.allow, method).toBe('POST')
      expect(order, method).toEqual([])
    }
  })

  // 0.25.0's rule (#789): a missing, a wrong and a query-string secret are all refused.
  it('answers 401 to a missing or a wrong secret, and to one sent in the query string, and clears nothing', async () => {
    const { default: handler } = await import('../../packages/core/src/runtime/server/routes/cacheClear')
    const requests: Array<{ headers: Record<string, string>, url?: string }> = [
      { headers: {} },
      { headers: { 'x-druxt-secret': '' } },
      { headers: { 'x-druxt-secret': 'wrong' } },
      { headers: { 'x-druxt-secret': 'secret ' } },
      // The secret in the URL would reach an access log, so it is not read from there.
      { headers: {}, url: '/api/_druxt/cache/clear?secret=secret' },
      { headers: {}, url: '/api/_druxt/cache/clear?x-druxt-secret=secret' },
    ]
    for (const { headers, url } of requests) {
      order.length = 0
      const res = { statusCode: 200, setHeader: () => {} }
      const body = await (handler as unknown as (e: unknown) => Promise<unknown>)({ method: 'POST', path: url, node: { req: { headers, url }, res } })
      expect(res.statusCode, JSON.stringify({ headers, url })).toBe(401)
      expect(body).toBe('')
      expect(order).toEqual([])
    }
  })

  // A hold whose storage fails rejects. The holds after it are still cleared.
  it('tells every module, though one before the others fails, and then answers 500', async () => {
    const { default: handler } = await import('../../packages/core/src/runtime/server/routes/cacheClear')
    order.length = 0
    nitro.listeners = [() => { throw new Error('storage down') }, () => { order.push('later hold') }]
    const res = { statusCode: 200, setHeader: () => {} }
    const answered = (handler as unknown as (e: unknown) => Promise<unknown>)({ method: 'POST', node: { req: { headers: { 'x-druxt-secret': 'secret' } }, res } })
    await expect(answered).rejects.toThrow('storage down')
    expect(order).toEqual(['clearHttpCache', 'clearServerClients', 'callHook:druxt:cache:clear', 'later hold'])
  })

  it('answers 204 once the caches are cleared', async () => {
    const { default: handler } = await import('../../packages/core/src/runtime/server/routes/cacheClear')
    order.length = 0
    const res = { statusCode: 200, setHeader: () => {} }
    await (handler as unknown as (e: unknown) => Promise<unknown>)({ method: 'POST', node: { req: { headers: { 'x-druxt-secret': 'secret' } }, res } })
    expect(res.statusCode).toBe(204)
    expect(order).toHaveLength(3)
  })

  // Registered while the secret may still arrive at runtime: with none, the route is not there, whatever is sent.
  it.each([undefined, ''])('answers 404 to every request with the secret %j, and clears nothing', async (secret) => {
    cache.secret = secret
    const { default: handler } = await import('../../packages/core/src/runtime/server/routes/cacheClear')
    for (const method of ['POST', 'GET']) {
      for (const headers of [{}, { 'x-druxt-secret': '' }, { 'x-druxt-secret': 'secret' }]) {
        order.length = 0
        const sent: Record<string, string> = {}
        const res = { statusCode: 200, setHeader: (name: string, value: string) => { sent[name.toLowerCase()] = value } }
        const body = await (handler as unknown as (e: unknown) => Promise<unknown>)({ method, node: { req: { headers }, res } })
        expect(res.statusCode, `${method} ${JSON.stringify(headers)}`).toBe(404)
        expect(body).toBe('')
        expect(sent).not.toHaveProperty('allow')
        expect(order).toEqual([])
      }
    }
  })
})
