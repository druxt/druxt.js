import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt, NuxtApp } from 'nuxt/schema'
import { afterAll, describe, expect, it } from 'vitest'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

/** The app's route middleware, by name, once every module has resolved the app, for a site with these middleware of its own. */
const middlewareOf = async (druxt: Record<string, unknown>, own: Array<{ name: string, path: string }> = []) => {
  const nuxt = await loadNuxt({
    cwd: join(root, 'test/unit/fixtures/compat-axios'),
    ready: true,
    overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown>,
  })
  loaded.push(nuxt)
  const app = { middleware: own.map((middleware) => ({ ...middleware, global: false })) } as unknown as NuxtApp
  await nuxt.callHook('app:resolve', app)
  return Object.fromEntries(app.middleware.map((middleware) => [middleware.name, middleware.path]))
}

// A 1.x page was guarded with nuxt/auth's `middleware: 'auth'`.
describe('the compat module\'s auth middleware', () => {
  it('runs core\'s druxt-auth guard under the 1.x name, on a site with druxt.auth', async () => {
    const middleware = await middlewareOf({ auth: { clientId: 'site', scope: 'editor' } })
    expect(middleware['druxt-auth']).toMatch(/runtime\/middleware\/auth/)
    expect(middleware.auth).toBe(middleware['druxt-auth'])
  }, 120_000)

  it('leaves a site its own middleware of that name', async () => {
    const middleware = await middlewareOf({ auth: { clientId: 'site', scope: 'editor' } }, [{ name: 'auth', path: '/site/app/middleware/auth.ts' }])
    expect(middleware.auth).toBe('/site/app/middleware/auth.ts')
    expect(middleware['druxt-auth']).toMatch(/runtime\/middleware\/auth/)
  }, 120_000)

  it('adds none on a site that signs nobody in', async () => {
    const middleware = await middlewareOf({})
    expect(Object.keys(middleware).filter((name) => name === 'auth' || name === 'druxt-auth')).toEqual([])
  }, 120_000)
})
