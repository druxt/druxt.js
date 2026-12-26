import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

/** Loads @druxt/core with these `druxt.auth` options, and returns the app and the auto-imports it registered. */
const load = async (auth?: Record<string, unknown>) => {
  const nuxt = await loadNuxt({
    cwd: join(root, 'test/unit/fixtures/core-module'),
    ready: true,
    overrides: { _prepare: true, ...(auth ? { druxt: { baseUrl: 'https://drupal.test', auth } } : {}) } as Record<string, unknown>,
  })
  loaded.push(nuxt)
  const imports: Array<{ name: string }> = []
  await nuxt.callHook('imports:extend', imports as never)
  const routes = nuxt.options.serverHandlers.map((handler) => handler.route)
  const publicAuth = (nuxt.options.runtimeConfig.public.druxt as { auth?: { password?: boolean } }).auth
  return { routes, imports: imports.map((entry) => entry.name), password: publicAuth?.password }
}

afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('the core module\'s client headers', () => {
  // `druxt.headers` is a client option. Both sides' clients are built from the public config, so every page holds it.
  it('warns at build with DRUXT_E01009 when druxt.headers names a credential, and still gives the client its headers', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const headersOf = async (headers?: Record<string, string>) => {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...(headers ? { headers } : {}) } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      return (nuxt.options.runtimeConfig.public.druxt as { headers?: Record<string, string> }).headers
    }
    try {
      const set = { authorization: 'Basic 0123456789', Cookie: 'gate=open', 'X-Site': 'docs' }
      expect(await headersOf(set)).toEqual(set)
      const text = written.join('')
      expect(written.filter((line) => line.includes('DRUXT_E01009'))).toHaveLength(1)
      expect(text).toContain('druxt.headers.authorization')
      expect(text).toContain('druxt.headers.Cookie')
      expect(text).not.toContain('X-Site')
      // The warning names the headers, never their values.
      expect(text).not.toContain('0123456789')
      expect(text).not.toContain('gate=open')
      written.length = 0
      expect(await headersOf({ 'X-Site': 'docs' })).toEqual({ 'X-Site': 'docs' })
      await headersOf()
      expect(written.join('')).not.toContain('DRUXT_E01009')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

describe('the core module\'s browser sign-in', () => {
  // On Simple OAuth 6, a token holds the roles its scopes name and no others: with none, a signed-in editor reads less
  // than an anonymous visitor.
  it('warns at build with DRUXT_E01004 when browser sign-in names no scope, and not when it names one', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      await load({ clientId: 'site' })
      expect(written.filter((line) => line.includes('DRUXT_E01004'))).toHaveLength(1)
      expect(written.join('')).toContain('druxt.auth.scope')
      written.length = 0
      await load({ clientId: 'site', scope: 'editor' })
      await load()
      expect(written.join('')).not.toContain('DRUXT_E01004')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

describe('the core module\'s cache options', () => {
  it('puts content and maxSize in the public config, and keeps the secret private', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', cache: { content: true, maxSize: 1024, ttl: 60, secret: 'shared' } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as { cache?: unknown }).cache).toEqual({ content: true, maxSize: 1024, ttl: 60 })
    expect((nuxt.options.runtimeConfig.druxt as { cache?: { secret?: string } }).cache?.secret).toBe('shared')
  }, 120_000)

  it('turns the server cache on in production when the site sets none, and leaves it off when the site sets false', async () => {
    const cacheOf = async (druxt: Record<string, unknown>) => {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      return (nuxt.options.runtimeConfig.public.druxt as { cache?: unknown }).cache
    }
    expect(await cacheOf({})).toEqual({})
    expect(await cacheOf({ cache: false })).toBe(false)
  }, 120_000)

  it('gives the proxy the session cookie pattern in development, where the cache is off', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      dev: true,
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', cache: { sessionCookie: 'site_session' } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as { cache?: unknown }).cache).toBe(false)
    expect((nuxt.options.runtimeConfig.druxt as { proxy?: { sessionCookie?: string } }).proxy?.sessionCookie).toBe('site_session')
  }, 120_000)
})
