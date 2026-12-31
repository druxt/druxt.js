import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt, NuxtApp, NuxtPage } from 'nuxt/schema'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { pageMiddleware } from '../../packages/compat/src/utils/page-middleware'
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

// Nuxt 4 reads a page's middleware from its page meta alone, so an option by itself guards nothing.
describe('a 1.x page\'s middleware option', () => {
  it.each([
    ['a string', `export default { name: 'Account', middleware: 'auth' }`, ['auth']],
    ['a list', `export default {\n  middleware: ['stats', "auth"], // both\n}`, ['stats', 'auth']],
    ['a component made by a function', `import { defineComponent } from 'vue'\nexport default defineComponent({ data: () => ({ a: '}' }), 'middleware': 'auth' })`, ['auth']],
    ['an option after code of every kind', 'export default { /* { */ a: `${"}"}{`, b: /[/}]{/, c: 4 / 2 / 1, d() { return "\\"}" }, middleware: \'auth\' }', ['auth']],
    ['no option', `export default { data: () => ({ middleware: 'auth' }) } // middleware: 'auth'`, []],
    ['an option of another object', `const old = { middleware: 'auth' }\nexport default { old }`, []],
    ['a function', `export default { middleware({ redirect }) { redirect('/') } }`, []],
    ['a function as a value', `export default { middleware: ({ redirect }) => redirect('/') }`, []],
  ])('is read from %s', (_, script, names) => {
    expect(pageMiddleware(`<template><p>middleware: 'auth'</p></template>\n<script>\n${script}\n</script>`, 'page.vue')).toEqual({ names, unread: false })
    expect(pageMiddleware(script, 'page.ts')).toEqual({ names, unread: false })
  })

  it.each(['export default { middleware: guards }', 'export default { middleware }', `export default { middleware: ['auth', ...guards] }`])('is known only as the page runs in %s', (script) => {
    expect(pageMiddleware(script, 'page.js').unread).toBe(true)
  })

  it('runs the auth middleware on the page, beside the middleware of its page meta', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'druxt-pages-'))
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const page = (name: string, middleware: string, more: Partial<NuxtPage> = {}): NuxtPage => {
        const file = join(dir, `${name}.vue`)
        writeFileSync(file, `<script>\nexport default { ${middleware} }\n</script>\n`)
        return { path: `/${name}`, file, ...more }
      }
      const pages = [
        page('account', `middleware: 'auth'`, { children: [page('orders', `middleware: ['auth']`), page('help', `middleware: 'stats'`)] }),
        page('meta', `middleware: 'auth'`, { meta: { middleware: 'stats' } }),
        page('unread', 'middleware: guards'),
        { path: '/none' },
      ]
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/compat-axios'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site' } } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      await nuxt.callHook('pages:resolved', pages)
      const [account, meta, unread, none] = pages
      expect(account!.meta).toEqual({ middleware: ['auth'] })
      expect(account!.children!.map((child) => child.meta)).toEqual([{ middleware: ['auth'] }, undefined])
      expect(meta!.meta).toEqual({ middleware: ['stats', 'auth'] })
      expect([unread!.meta, none!.meta]).toEqual([undefined, undefined])
      expect(written.join('').match(/the middleware option of \S+ is known only as the page runs/g)).toHaveLength(1)
      expect(written.join('')).toContain('unread.vue')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
