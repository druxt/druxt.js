// cspell:ignore languageswitcher (Umami's block machine name)
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { readPayload } from './payload'

const root = fileURLToPath(new URL('./fixtures/generate/', import.meta.url))
const out = (path: string) => `${root}.output/public${path}`
const read = (path: string) => readFileSync(out(path), 'utf8')

describe('nuxt generate with @druxt/router', () => {
  /** A generated page's payload, as values. */
  const payloadAt = (path: string) => readPayload(`<script type="application/json" data-nuxt-data>${read(path)}</script>`)
  beforeAll(() => {
    execFileSync('yarn', ['nuxi', 'generate', root], { stdio: 'inherit', env: { ...process.env, DRUXT_BASE_URL: process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888' } })
  }, 300_000)

  it('gives each prerendered page its own route', () => {
    expect(read('/en/recipes/borscht-with-pork-ribs/index.html')).toContain('<title>Borscht with pork ribs</title>')
    expect(read('/index.html')).not.toContain('Borscht with pork ribs')
    expect(read('/en/recipes/borscht-with-pork-ribs/_payload.json')).toContain('borscht-with-pork-ribs')
  })

  // devalue's flat array: the first entry points at the data, through Nuxt's reducer.
  const payloadOf = (text: string) => JSON.parse(text) as unknown[]
  const dataOf = (payload: unknown[]) => payload[(payload[(payload[0] as { data: number }).data] as [string, number])[1]] as Record<string, number>
  const keys = (path: string) => Object.keys(dataOf(payloadOf(read(path))))

  // Client navigation reads a page's route from its payload, so the static site needs no backend to move between pages.
  it('writes each page\'s resolved route into its payload, for client navigation with no backend', () => {
    expect(keys('/en/recipes/borscht-with-pork-ribs/_payload.json')).toContain('druxt:route:/en/recipes/borscht-with-pork-ribs')
    expect(keys('/_payload.json')).toContain('druxt:route:/')
  })

  // The route a page carries is pathnames only: Decoupled Router's links name the backend a static site has none of.
  it('writes no backend origin in a page\'s route', () => {
    const host = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').host
    for (const [path, page] of [['/en/recipes/borscht-with-pork-ribs/_payload.json', '/en/recipes/borscht-with-pork-ribs'], ['/_payload.json', '/']]) {
      const payload = payloadOf(read(path!))
      const reached = new Set<number>()
      const walk = (index: number) => {
        if (reached.has(index) || index < 0) return
        reached.add(index)
        const value = payload[index]
        if (value && typeof value === 'object') for (const child of Object.values(value)) if (typeof child === 'number') walk(child)
      }
      walk(dataOf(payload)[`druxt:route:${page}`]!)
      const values = [...reached].map((index) => payload[index])
      expect(values.filter((value) => typeof value === 'string' && value.includes(host))).toEqual([])
      expect(values.filter((value) => value && typeof value === 'object' && ('jsonapi' in value || 'canonical' in value))).toEqual([])
    }
  })

  // A prerendered page's own payload carries no store, so the entity and its display travel as copies in it.
  it('holds the entity and its display as copies in a prerendered entity page\'s payload', () => {
    const payload = payloadOf(read('/en/recipes/borscht-with-pork-ribs/_payload.json'))
    const data = dataOf(payload)
    const key = Object.keys(data).find((k) => k.startsWith('druxt:DruxtEntity:') && k.includes('"node--recipe"'))!
    const state = payload[(payload[data[key]!] as { state: number }).state] as { entity: number, display: number }
    expect(Object.keys(payload[state.entity] as object)).toEqual(expect.arrayContaining(['type', 'id', 'fields', 'copy', 'omitted']))
    expect(Object.keys(payload[state.display] as object)).toEqual(expect.arrayContaining(['id', 'copy']))
  })

  // A backend provisioned afresh, as CI's is, gives every entity another uuid, so the fixtures match in shape: each uuid read as one.
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
  const shape = <T>(value: T): T => JSON.parse(JSON.stringify(value).replace(UUID, '<uuid>')) as T

  // test/nuxt/static-navigation.test.ts navigates on these payloads, captured from this build: they must stay its own.
  it('matches the payloads the static navigation test replays', () => {
    const fixture = (name: string) => Object.keys(dataOf(payloadOf(readFileSync(fileURLToPath(new URL(`../__fixtures__/static/${name}.payload.json`, import.meta.url)), 'utf8'))))
    // Compared as sets. Two components that fetch side by side, such as a block region and the breadcrumb, reach the
    // payload in either order, and the replay reads each entry by its key.
    const sorted = (list: string[]) => [...shape(list)].sort()
    expect(sorted(fixture('recipe'))).toEqual(sorted(keys('/en/recipes/borscht-with-pork-ribs/_payload.json')))
    expect(sorted(fixture('front'))).toEqual(sorted(keys('/_payload.json')))
  })

  it('renders the menu every page shares on each prerendered page, not the first alone', () => {
    // The two recipes share one language, so one menu entry: the second page's store starts empty.
    for (const page of ['/index.html', '/en/recipes/borscht-with-pork-ribs/index.html', '/en/recipes/fiery-chili-sauce/index.html']) {
      const html = read(page)
      expect(html, page).toContain('druxt-menu--main')
      expect(html, page).toMatch(/<nav[^>]*druxt-menu--main[\s\S]*?<a[^>]*>[^<]+<\/a>/)
    }
  })

  it('writes no router class into any page, as Druxt\'s classes and aria-current carry the state', () => {
    const pages = readdirSync(out('/'), { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.html'))
    expect(pages.length).toBeGreaterThanOrEqual(3)
    for (const page of pages) expect(read(`/${page}`), page).not.toMatch(/router-link-(exact-)?active/)
  })

  // The front page has one URL: its alias is a redirect page to the prefixed root, which is written too.
  it('writes the front page\'s alias as a redirect to its language\'s prefixed root', () => {
    expect(read('/node/index.html')).toMatch(/http-equiv="refresh" content="0; url=\/en"/)
    expect(read('/en/index.html')).toContain('data-nuxt-data')
  })

  // The static mode follows nitro.static: the build lists what it generated, so the browser knows a page it did not.
  it('writes the prerender manifest: the pages it generated, and its redirect pages by source', () => {
    const manifest = JSON.parse(read('/api/_druxt/prerender.json')) as { routes: string[], redirects: Record<string, string> }
    expect(manifest.routes).toEqual(expect.arrayContaining(['/', '/en', '/en/recipes/borscht-with-pork-ribs']))
    expect(manifest.routes).not.toContain('/200.html')
    expect(manifest.redirects).toMatchObject({ '/node': '/en', '/recipes/borscht-with-pork-ribs': '/en/recipes/borscht-with-pork-ribs' })
    // test/nuxt/static-navigation.test.ts navigates on this manifest: it must stay the build's own.
    const fixture = JSON.parse(readFileSync(fileURLToPath(new URL('../__fixtures__/static/prerender.json', import.meta.url)), 'utf8')) as unknown
    expect(fixture).toEqual(manifest)
  })

  // Nothing in this site's browser uses Drupal's address: it is static, its files are copied and nobody signs in.
  it('writes Drupal\'s address into no page, payload or script of the build', () => {
    const host = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').host
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`])
    const text = files(out('')).filter((file) => /\.(?:html|json|js|mjs|css)$/.test(file))
    expect(text.length).toBeGreaterThan(5)
    expect(text.filter((file) => readFileSync(file, 'utf8').includes(host))).toEqual([])
    // The page still marks the build static, and gives the browser no host for Drupal.
    expect(read('/index.html')).toMatch(/baseUrlHidden:true|"baseUrlHidden":true/)
  })

  // A page that was not built: the static host serves its 404 page, the app's shell, whose middleware answers a 404.
  it('writes the 404 page a static host serves for a page that was not built', () => {
    expect(read('/404.html')).toContain('id="__nuxt"')
    expect(existsSync(out('/not-built/index.html'))).toBe(false)
  })

  // druxt.static.files: a public file's URL stays on the site, and the build copied the file there.
  it('keeps a public file on the site and copies it into the build, with static.files', () => {
    const page = read('/en/recipes/borscht-with-pork-ribs/index.html')
    expect(page).toContain('src="/sites/default/files/borscht-with-pork-ribs-umami.jpg"')
    expect(page).not.toContain(`${process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888'}/sites/default/files/`)
    const bytes = readFileSync(out('/sites/default/files/borscht-with-pork-ribs-umami.jpg'))
    expect([bytes[0], bytes[1]]).toEqual([0xFF, 0xD8])
  })

  // druxt.static.routes: Drupal's published pages reach the druxt:prerender hook, and what leaves it is built.
  it('offers Drupal\'s published pages to the druxt:prerender hook, under each language\'s prefix, and builds what it keeps', () => {
    const proposed = JSON.parse(readFileSync(`${root}node_modules/.cache/druxt-prerender-routes.json`, 'utf8')) as string[]
    expect(proposed).toEqual(expect.arrayContaining(['/', '/en', '/es', '/en/recipes/borscht-with-pork-ribs', '/es/recipes/borscht-con-costillas-de-cerdo']))
    // A translation's page is under its own prefix only, and nothing is unprefixed but the root.
    expect(proposed.filter((route) => route.startsWith('/en/') && route.includes('borscht-con-'))).toEqual([])
    expect(proposed.filter((route) => !/^\/(?:en|es)(?:\/|$)|^\/$/.test(route))).toEqual([])
    expect(existsSync(out('/es/recipes/borscht-con-costillas-de-cerdo/index.html'))).toBe(true)
    expect(read('/es/recipes/borscht-con-costillas-de-cerdo/index.html')).toContain('<title>Borscht con costillas de cerdo</title>')
  })

  it('writes the target of a prerendered redirect', () => {
    expect(read('/recipes/borscht-with-pork-ribs/index.html')).toContain('http-equiv="refresh"')
    expect(existsSync(out('/en/recipes/borscht-with-pork-ribs/index.html'))).toBe(true)
  })

  // A client navigation on a generated site loads the page's data and no store, so the menu, the breadcrumb and a
  // region carry what they render beside their references.
  it('holds the menu\'s links, the trail and the region\'s placements as copies in a prerendered page\'s payload', () => {
    const data = payloadAt('/en/recipes/borscht-with-pork-ribs/_payload.json').data as Record<string, { state: Record<string, unknown> }>
    const entry = (prefix: string) => Object.entries(data).find(([key]) => key.startsWith(prefix))![1].state
    expect((entry('druxt:DruxtMenu:en:["main"').copy as unknown[]).length).toBeGreaterThan(0)
    expect(((entry('druxt:DruxtBreadcrumb:').read as { copy: Array<{ crumb: { text: string } }> }).copy).map((level) => level.crumb.text))
      .toEqual(['Home', 'Recipes', 'Borscht with pork ribs'])
    expect((entry('druxt:DruxtBlockRegion:').copy as Array<{ attributes: { drupal_internal__id: string } }>).map((block) => block.attributes.drupal_internal__id))
      .toEqual(['umami_languageswitcher', 'umami_account_menu'])
  })

  // test/nuxt/static-navigation-nav.test.ts navigates on these payloads, captured from this build: they must stay its own.
  it('matches the payloads the navigation modules\' static navigation test replays', () => {
    const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../__fixtures__/static-nav/${name}.payload.json`, import.meta.url)), 'utf8')
    const entries = (text: string) => {
      const data = readPayload(`<script type="application/json" data-nuxt-data>${text}</script>`).data as Record<string, unknown>
      return Object.fromEntries(Object.entries(data).filter(([key]) => /^druxt:Druxt(?:Menu|Breadcrumb|BlockRegion|Block):/.test(key)))
    }
    // Compared as a sorted list. Two blocks' keys can differ by their uuid alone, and an object would keep one of them.
    const listed = (text: string) => Object.entries(entries(text)).map((entry) => JSON.stringify(shape(entry))).sort()
    expect(listed(fixture('front'))).toEqual(listed(read('/_payload.json')))
    expect(listed(fixture('recipe'))).toEqual(listed(read('/en/recipes/borscht-with-pork-ribs/_payload.json')))
  })
})
