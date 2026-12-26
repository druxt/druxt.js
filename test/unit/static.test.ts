import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyFiles, fileCollector, prerenderCollector, prerenderPaths, readPrerenderPages, redirectOf, resolveStatic } from '../../packages/core/src/utils/static'
import type { DruxtClient } from '@druxt/client'

describe('resolveStatic()', () => {
  it('follows nitro.static unless druxt.static says otherwise', () => {
    expect(resolveStatic(undefined, true)).toEqual({ enabled: true, routes: true, files: false, hybrid: false })
    expect(resolveStatic(undefined, false)).toEqual({ enabled: false, routes: false, files: false, hybrid: false })
    expect(resolveStatic(false, true)).toEqual({ enabled: false, routes: false, files: false, hybrid: false })
    expect(resolveStatic(true, false)).toEqual({ enabled: true, routes: true, files: false, hybrid: false })
    expect(resolveStatic({ files: true }, true)).toEqual({ enabled: true, routes: true, files: true, hybrid: false })
    // An object sets the mode's options, not the mode. So one config serves `nuxt build` and `nuxt generate`.
    expect(resolveStatic({ files: true }, false)).toEqual({ enabled: false, routes: false, files: false, hybrid: false })
    expect(resolveStatic({ enabled: true, files: true }, false)).toEqual({ enabled: true, routes: true, files: true, hybrid: false })
    expect(resolveStatic({ enabled: false, files: true }, true)).toEqual({ enabled: false, routes: false, files: false, hybrid: false })
    expect(resolveStatic({ routes: false }, true)).toEqual({ enabled: true, routes: false, files: false, hybrid: false })
    expect(resolveStatic({ hybrid: true }, true)).toEqual({ enabled: true, routes: true, files: false, hybrid: true })
    expect(resolveStatic({ routes: ['node--article', /^taxonomy_term--/] }, true)).toEqual({ enabled: true, routes: true, types: ['node--article', /^taxonomy_term--/], files: false, hybrid: false })
    expect(resolveStatic({ routes: ['node--article'] }, false)).toEqual({ enabled: false, routes: false, files: false, hybrid: false })
    expect(resolveStatic({ enabled: true, routes: ['node--article'] }, false)).toEqual({ enabled: true, routes: true, types: ['node--article'], files: false, hybrid: false })
  })
})

describe('the prerender manifest', () => {
  it('reads a prerendered redirect page\'s target', () => {
    expect(redirectOf('<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=/en"></head></html>')).toBe('/en')
    expect(redirectOf('<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=/en/a%20b?x=1&amp;y=2"></head></html>')).toBe('/en/a%20b?x=1&y=2')
    expect(redirectOf('<html><head><title>Page</title></head><body>url=/en</body></html>')).toBeUndefined()
    // Each reference is decoded once: an escaped ampersand before `lt;` is an ampersand, not a `<`.
    expect(redirectOf('<meta http-equiv="refresh" content="0; url=/en?q=&amp;lt;b&amp;gt;&quot;&#39;&lt;">')).toBe('/en?q=&lt;b&gt;"\'<')
  })

  it('lists the pages it generated and the redirects it wrote, without the fallbacks, payloads or failures', () => {
    const collect = prerenderCollector()
    collect.add({ route: '/', fileName: '/index.html', contents: '<html>Home</html>' })
    collect.add({ route: '/_payload.json', fileName: '/_payload.json', contents: '[]' })
    collect.add({ route: '/200.html', fileName: '/200.html', contents: '<html></html>' })
    collect.add({ route: '/404.html', fileName: '/404.html', contents: '<html></html>' })
    collect.add({ route: '/node', fileName: '/node/index.html', contents: '<html><head><meta http-equiv="refresh" content="0; url=/en"></head></html>' })
    collect.add({ route: '/en/recipes/a', fileName: '/en/recipes/a/index.html', contents: '<html>A</html>' })
    collect.add({ route: '/broken', fileName: '/broken/index.html', contents: '<html>500</html>', error: new Error('500') })
    expect(collect.manifest()).toEqual({ routes: ['/', '/en/recipes/a'], redirects: { '/node': '/en' } })
  })
})

describe('the manifest\'s path', () => {
  it('is where the router reads it as where core writes it', async () => {
    const core = await import('../../packages/core/src/utils/static')
    const router = await import('../../packages/router/src/runtime/utils/static')
    expect(router.DRUXT_PRERENDER_MANIFEST).toBe(core.DRUXT_PRERENDER_MANIFEST)
    expect(router.manifestPath('/en/recipes/a/')).toBe('/en/recipes/a')
    expect(router.manifestPath('/')).toBe('/')
  })
})

describe('the files a static build copies', () => {
  it('collects each site-relative path in Drupal\'s public files from a page and its payload, once, with its query', () => {
    const files = fileCollector('/')
    files.scan('<img src="/sites/default/files/a.jpg" srcset="/sites/default/files/styles/wide/public/a.jpg?itok=x 1x, /sites/default/files/styles/wide/public/a.jpg?itok=x 2x"><a href="/sites/default/files/b%20c.pdf">b</a><img src="http://drupal.test/sites/default/files/absolute.jpg"><a href="/system/files/private.pdf">p</a>')
    files.scan('["/sites/default/files/a.jpg","/sites/default/files/d.png?x=1&amp;y=2","text /sites/default/files/a.jpg"]')
    expect(files.files).toEqual([
      { file: '/sites/default/files/a.jpg', request: '/sites/default/files/a.jpg' },
      { file: '/sites/default/files/b%20c.pdf', request: '/sites/default/files/b%20c.pdf' },
      { file: '/sites/default/files/d.png', request: '/sites/default/files/d.png?x=1&y=2' },
      { file: '/sites/default/files/styles/wide/public/a.jpg', request: '/sites/default/files/styles/wide/public/a.jpg?itok=x' },
    ])
  })

  it('ends a srcset entry with no size before the comma after it, and keeps a comma in a file name', () => {
    const files = fileCollector('/')
    files.scan('<img srcset="/sites/default/files/a.jpg, /sites/default/files/b.jpg?itok=x,\n /sites/default/files/c,d.jpg 2x">')
    // A quoted URL is whole, comma and all.
    files.scan('<img src="/sites/default/files/e,.jpg"><img src="/sites/default/files/f,">')
    expect(files.files).toEqual([
      { file: '/sites/default/files/a.jpg', request: '/sites/default/files/a.jpg' },
      { file: '/sites/default/files/b.jpg', request: '/sites/default/files/b.jpg?itok=x' },
      { file: '/sites/default/files/c,d.jpg', request: '/sites/default/files/c,d.jpg' },
      { file: '/sites/default/files/e,.jpg', request: '/sites/default/files/e,.jpg' },
      { file: '/sites/default/files/f,', request: '/sites/default/files/f,' },
    ])
  })

  it('keeps a bracket in a file name, and ends a path before a bracket it did not open', () => {
    const files = fileCollector('/')
    files.scan('<img src="/sites/default/files/a(1).jpg"><div style="background: url(/sites/default/files/b.png)"></div>')
    files.scan('["url(/sites/default/files/d(1).png)","(see /sites/default/files/e.pdf)"]')
    expect(files.files.map((file) => file.file)).toEqual([
      '/sites/default/files/a(1).jpg',
      '/sites/default/files/b.png',
      '/sites/default/files/d(1).png',
      '/sites/default/files/e.pdf',
    ])
  })

  it('finds a path that follows a closing bracket with nothing between them', () => {
    const files = fileCollector('/')
    // Minified CSS puts one rule straight after another, and a value can list two images.
    files.scan('<style>.a{background:url(/sites/default/files/a.png)}.b{background:url(/sites/default/files/b.png)}</style>')
    files.scan('<div style="background:url(/sites/default/files/c.png),url(/sites/default/files/d(1).png)"></div>')
    expect(files.files.map((file) => file.file)).toEqual([
      '/sites/default/files/a.png',
      '/sites/default/files/b.png',
      '/sites/default/files/c.png',
      '/sites/default/files/d(1).png',
    ])
  })

  it('reads minified CSS that names thousands of files in good time', () => {
    const files = fileCollector('/')
    const started = Date.now()
    files.scan(Array.from({ length: 20_000 }, (_, i) => `.a${i}{background:url(/sites/default/files/${i}.png)}`).join(''))
    expect(files.files).toHaveLength(20_000)
    expect(Date.now() - started).toBeLessThan(1500)
  })

  it('reads the paths under the app\'s base URL', () => {
    const files = fileCollector('/docs/')
    files.scan('<img src="/docs/sites/default/files/a.jpg"><img src="/sites/default/files/b.jpg">')
    expect(files.files.map((file) => file.file)).toEqual(['/sites/default/files/a.jpg'])
  })

  describe('copyFiles()', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('writes each file Drupal answers into the output, decoded, without its query, and warns about the rest', async () => {
      const publicDir = mkdtempSync(join(tmpdir(), 'druxt-static-'))
      const requested: string[] = []
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        requested.push(url)
        if (url.endsWith('/missing.png')) return new Response('', { status: 404 })
        return new Response(Buffer.from(`file ${url}`), { status: 200 })
      }))
      const warnings: string[] = []
      const copied = await copyFiles([
        { file: '/sites/default/files/a%20b.jpg', request: '/sites/default/files/a%20b.jpg' },
        { file: '/sites/default/files/styles/wide/public/a.jpg', request: '/sites/default/files/styles/wide/public/a.jpg?itok=x' },
        { file: '/sites/default/files/missing.png', request: '/sites/default/files/missing.png' },
        { file: '/sites/default/files/../../../../outside.txt', request: '/sites/default/files/../../../../outside.txt' },
      ], { origin: 'http://drupal.test/', publicDir, warn: (message) => warnings.push(message), concurrency: 2 })
      expect(copied).toBe(2)
      expect(readFileSync(join(publicDir, 'sites/default/files/a b.jpg'), 'utf8')).toBe('file http://drupal.test/sites/default/files/a%20b.jpg')
      expect(existsSync(join(publicDir, 'sites/default/files/styles/wide/public/a.jpg'))).toBe(true)
      expect(requested).toContain('http://drupal.test/sites/default/files/styles/wide/public/a.jpg?itok=x')
      expect(warnings).toHaveLength(2)
      expect(warnings[0]).toMatch(/^DRUXT_E01005: \/sites\/default\/files\/missing\.png was not copied .* Drupal answered 404/)
      expect(warnings[1]).toContain('leaves the output directory')
      expect(requested.some((url) => url.includes('outside'))).toBe(false)
    })

    it('copies no file from where a redirect points, when it is told to follow none', async () => {
      const publicDir = mkdtempSync(join(tmpdir(), 'druxt-static-'))
      // As fetch does: a manual redirect is answered as it is, and any other is followed.
      const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.redirect === 'manual'
        ? new Response(null, { status: 302, headers: { location: 'http://internal.test/secret' } })
        : new Response('from elsewhere', { status: 200 }))
      vi.stubGlobal('fetch', fetch)
      const warnings: string[] = []
      const logo = { file: '/api/_druxt/settings/assets/logo.svg', request: 'https://cdn.test/logo.svg' }
      expect(await copyFiles([logo], { origin: '', publicDir, redirect: 'manual', warn: (message) => warnings.push(message) })).toBe(0)
      expect(existsSync(join(publicDir, logo.file))).toBe(false)
      expect(warnings).toEqual([expect.stringMatching(/^DRUXT_E01005: .*logo\.svg was not copied .* answered 302/)])
      // A file of a page is read as before.
      expect(await copyFiles([logo], { origin: '', publicDir, warn: (message) => warnings.push(message) })).toBe(1)
    })

    it('writes over no file of the build that a path climbs to, however it is spelled', async () => {
      const publicDir = mkdtempSync(join(tmpdir(), 'druxt-static-'))
      writeFileSync(join(publicDir, 'index.html'), 'the page')
      const fetch = vi.fn(async () => new Response('from Drupal', { status: 200 }))
      vi.stubGlobal('fetch', fetch)
      const warnings: string[] = []
      const climbing = ['/sites/default/files/../../../index.html', '/sites/default/files/%2e%2e/%2E%2E/../index.html', '/sites/default/files/..%2f..%2f../index.html', '/sites/default/files/..%5c..%5c../index.html', '/sites/default/files/./../../../index.html']
      expect(await copyFiles(climbing.map((file) => ({ file, request: file })), { origin: 'http://drupal.test', publicDir, warn: (message) => warnings.push(message) })).toBe(0)
      expect(readFileSync(join(publicDir, 'index.html'), 'utf8')).toBe('the page')
      expect(fetch).not.toHaveBeenCalled()
      expect(warnings).toHaveLength(climbing.length)
      // Dots in a file's name climb nowhere.
      expect(await copyFiles([{ file: '/sites/default/files/a..b/...c.png', request: '/sites/default/files/a..b/...c.png' }], { origin: 'http://drupal.test', publicDir, warn: (message) => warnings.push(message) })).toBe(1)
    })
  })
})

describe('the pages a static build prerenders', () => {
  const languages = [{ langcode: 'en', prefix: 'en', default: true as const }, { langcode: 'es', prefix: 'es' }]

  it('lists each language\'s root and each page under its language\'s prefix, at its alias or its system path', () => {
    expect(prerenderPaths(languages, [
      { alias: '/recipes/a', system: '/node/1', langcode: 'en' },
      { alias: '/recipes/a-es', system: '/node/1', langcode: 'es' },
      { alias: null, system: '/node/2', langcode: 'en' },
      { alias: '/tags/x', system: '/taxonomy/term/3', langcode: 'und' },
      { alias: null, system: '/taxonomy/term/', langcode: 'en' },
      { alias: '/recipes/a', system: '/node/1', langcode: 'en' },
    ])).toEqual(['/', '/en', '/en/node/2', '/en/recipes/a', '/en/tags/x', '/es', '/es/recipes/a-es'])
  })

  it('lists a one-language site unprefixed', () => {
    expect(prerenderPaths([], [{ alias: '/about', system: '/node/1', langcode: 'en' }])).toEqual(['/', '/about'])
    expect(prerenderPaths([{ langcode: 'en', prefix: '', default: true }], [{ alias: '/about', system: '/node/1', langcode: 'en' }])).toEqual(['/', '/about'])
  })

  it('reads the published nodes and terms of the types the index lists, under each prefix, in their own language only', async () => {
    const calls: Array<{ type: string, query: Record<string, unknown>, prefix: string }> = []
    const rows: Record<string, Array<Record<string, unknown>>> = {
      '/en node--recipe': [{ langcode: 'en', path: { alias: '/recipes/a' }, drupal_internal__nid: 1 }],
      '/es node--recipe': [{ langcode: 'es', path: { alias: '/recipes/a-es' }, drupal_internal__nid: 1 }, { langcode: 'en', path: { alias: '/recipes/b' }, drupal_internal__nid: 2 }],
      '/en taxonomy_term--tags': [{ langcode: 'en', path: { alias: null }, drupal_internal__tid: 3 }],
      '/es taxonomy_term--tags': [],
    }
    const client = {
      getIndex: async () => ({ 'node--recipe': {}, 'taxonomy_term--tags': {}, 'media--image': {}, 'node_type--node_type': {} }),
      getCollectionAll: async (type: string, query: { getQueryObject: () => Record<string, unknown> }, prefix: string) => {
        calls.push({ type, query: query.getQueryObject(), prefix })
        return [{ data: (rows[`${prefix} ${type}`] || []).map((attributes) => ({ type, id: String(attributes.drupal_internal__nid || attributes.drupal_internal__tid), attributes })) }]
      },
    } as unknown as DruxtClient
    const pages = await readPrerenderPages(client, languages)
    expect(pages).toEqual([
      { alias: '/recipes/a', system: '/node/1', langcode: 'en' },
      { alias: null, system: '/taxonomy/term/3', langcode: 'en' },
      { alias: '/recipes/a-es', system: '/node/1', langcode: 'es' },
    ])
    expect(calls.map((call) => `${call.prefix} ${call.type}`).sort()).toEqual(Object.keys(rows).sort())
    expect(calls[0]!.query).toMatchObject({ fields: { 'node--recipe': 'path,langcode,drupal_internal__nid' }, filter: { status: '1' } })
  })

  it('fails, naming each type and language it could not list, rather than leave their pages out of the build', async () => {
    const client = {
      getIndex: async () => ({ 'node--recipe': {}, 'node--page': {}, 'taxonomy_term--tags': {} }),
      getCollectionAll: async (type: string, _query: unknown, prefix: string) => {
        if (`${prefix} ${type}` === '/es node--recipe') throw new Error('Request failed with status code 502')
        if (`${prefix} ${type}` === '/en taxonomy_term--tags') throw new Error('Request failed with status code 403')
        return [{ data: [] }]
      },
    } as unknown as DruxtClient
    const read = readPrerenderPages(client, languages)
    await expect(read).rejects.toThrow('node--recipe under /es (es): Request failed with status code 502')
    await expect(read).rejects.toThrow('taxonomy_term--tags under /en (en): Request failed with status code 403')
    await expect(read).rejects.toThrow(/^\[druxt\] The static build could not list Drupal's published pages/)
  })

  it('lists only the types druxt.static.routes names, by a string or a RegExp', async () => {
    const asked: string[] = []
    const client = {
      getIndex: async () => ({ 'node--article': {}, 'node--page': {}, 'taxonomy_term--tags': {}, 'taxonomy_term--flags': {}, 'media--image': {} }),
      getCollectionAll: async (type: string) => {
        asked.push(type)
        return [{ data: [] }]
      },
    } as unknown as DruxtClient
    await readPrerenderPages(client, [], ['node--article'])
    expect(asked).toEqual(['node--article'])
    asked.length = 0
    await readPrerenderPages(client, [], [/^node--/, 'taxonomy_term--tags'])
    expect(asked.sort()).toEqual(['node--article', 'node--page', 'taxonomy_term--tags'])
    asked.length = 0
    // An empty list lists nothing, and no list lists every node and term type.
    await readPrerenderPages(client, [], [])
    expect(asked).toEqual([])
    await readPrerenderPages(client, [])
    expect(asked.sort()).toEqual(['node--article', 'node--page', 'taxonomy_term--flags', 'taxonomy_term--tags'])
  })

  it('lists every type a global or sticky RegExp matches, and leaves the RegExp as it was', async () => {
    const asked: string[] = []
    const client = {
      getIndex: async () => ({ 'node--page': {}, 'node--recipe': {}, 'taxonomy_term--tags': {} }),
      getCollectionAll: async (type: string) => {
        asked.push(type)
        return [{ data: [] }]
      },
    } as unknown as DruxtClient
    for (const pattern of [/^node--/g, /node--/y]) {
      asked.length = 0
      pattern.lastIndex = 3
      await readPrerenderPages(client, [], [pattern])
      expect(asked.sort(), String(pattern)).toEqual(['node--page', 'node--recipe'])
      expect(pattern.lastIndex).toBe(3)
    }
  })

  it('reads a page in none of the site\'s languages once, and never another language\'s page under a prefix', async () => {
    const rows: Record<string, Array<Record<string, unknown>>> = {
      en: [{ langcode: 'und', path: { alias: '/tags/x' }, drupal_internal__tid: 3 }, { langcode: 'en', path: { alias: '/tags/y' }, drupal_internal__tid: 4 }],
      es: [{ langcode: 'und', path: { alias: '/tags/x' }, drupal_internal__tid: 3 }, { langcode: 'en', path: { alias: '/tags/y' }, drupal_internal__tid: 4 }, { langcode: 'zxx', path: { alias: '/tags/z' }, drupal_internal__tid: 5 }],
    }
    const client = {
      getIndex: async () => ({ 'taxonomy_term--tags': {} }),
      getCollectionAll: async (type: string, _query: unknown, prefix: string) => [{ data: rows[prefix.slice(1)]!.map((attributes) => ({ type, id: String(attributes.drupal_internal__tid), attributes })) }],
    } as unknown as DruxtClient
    // The default language is not the first one listed.
    const site = [{ langcode: 'es', prefix: 'es' }, { langcode: 'en', prefix: 'en', default: true as const }]
    const pages = await readPrerenderPages(client, site)
    expect(pages).toEqual([
      { alias: '/tags/x', system: '/taxonomy/term/3', langcode: 'und' },
      { alias: '/tags/y', system: '/taxonomy/term/4', langcode: 'en' },
    ])
    expect(prerenderPaths(site, pages)).toEqual(['/', '/en', '/en/tags/x', '/en/tags/y', '/es'])
  })

  it('fails on a type druxt.static.routes names that the site has no pages of, as a misspelt one is', async () => {
    const client = { getIndex: async () => ({ 'node--article': {}, 'media--image': {} }), getCollectionAll: async () => [{ data: [] }] } as unknown as DruxtClient
    await expect(readPrerenderPages(client, [], ['node--articles'])).rejects.toThrow('druxt.static.routes names \'node--articles\', which is not among the site\'s node and taxonomy term types: node--article.')
    await expect(readPrerenderPages(client, [], ['media--image'])).rejects.toThrow('druxt.static.routes names \'media--image\'')
  })

  it('names a one-language site\'s failed read as unprefixed', async () => {
    const client = {
      getIndex: async () => ({ 'node--page': {} }),
      getCollectionAll: async () => { throw new Error('Request failed with status code 500') },
    } as unknown as DruxtClient
    await expect(readPrerenderPages(client, [])).rejects.toThrow('node--page, unprefixed: Request failed with status code 500')
  })
})
