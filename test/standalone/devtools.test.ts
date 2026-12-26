import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'

/** What the server render carried to the browser for the Requests panel: each request's side, path and page. */
const serverRecords = (html: string): Array<{ side: unknown, path: unknown, page: unknown }> => {
  const data = JSON.parse(/<script type="application\/json" data-nuxt-data[^>]*>(.*?)<\/script>/s.exec(html)![1]!) as unknown[]
  // Devalue stores each value once, in a flat array, and an object or an array holds indexes.
  const at = (index: number): unknown => {
    const value = data[index]
    return Array.isArray(value) && typeof value[0] === 'string' && value[0].endsWith('Reactive') ? at(value[1] as number) : value
  }
  const state = at((at(0) as Record<string, number>).state!) as Record<string, number>
  const list = at(state['$sdruxt:devtools:requests']!) as number[]
  return list.map((index) => {
    const request = at(index) as Record<string, number>
    return { side: at(request.side!), path: at(request.path!), page: request.page === undefined ? undefined : at(request.page) }
  })
}

/** Each request the server render carried, as its side and path. */
const serverRequests = (html: string): string[] => serverRecords(html).map(({ side, path }) => `${side} ${path}`)

/** Development, with @druxt/devtools installed: what the Druxt tab in Nuxt DevTools reads from the dev server. */
describe('the development tools under nuxt dev', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/devtools', import.meta.url)),
    dev: true,
    server: true,
    setupTimeout: 300_000,
  })

  it('serves the tab\'s icon as SVG, keeping its own dark-scheme colours', async () => {
    const response = await fetch('/__druxt/devtools/icon.svg')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('image/svg+xml')
    const svg = await response.text()
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('prefers-color-scheme:dark')
    // The page beside it is still the page.
    expect(await $fetch<string>('/__druxt/devtools')).toContain('Open this from the Druxt tab in Nuxt DevTools')
  })

  it('carries the server render\'s requests to the browser, each marked as the server\'s', async () => {
    const requests = serverRequests(await $fetch<string>('/'))
    expect(requests).toContain('server /en/router/translate-path?path=/en/articles/give-your-oatmeal-the-ultimate-makeover')
    for (const path of ['/jsonapi/node/article/', '/jsonapi/media/image/', '/jsonapi/file/file/']) {
      expect(requests.some((request) => request.startsWith('server ') && request.includes(path)), path).toBe(true)
    }
  })

  // The browser shows them only while it shows that page, so a navigation with no visitor input never shows them on
  // another.
  it('labels each of the server render\'s requests with the page it rendered', async () => {
    const records = serverRecords(await $fetch<string>('/'))
    expect(records.length).toBeGreaterThan(0)
    expect([...new Set(records.map((record) => record.page))]).toEqual(['/'])
  })
})
