import { expect, it } from 'vitest'
import { fetch, url } from '@nuxt/test-utils/e2e'
import { page, payloadValues } from './payload'
import { standalone } from './standalone'

// The Pinia state the server put in the payload: devalue stores each value in a flat array, and an object holds indexes.
const routerState = (html: string): Record<string, unknown> | undefined => {
  const data = payloadValues(html)
  const pinia = data.find((x) => x && typeof x === 'object' && 'druxtRouter' in x) as Record<string, number> | undefined
  const state = pinia ? data[pinia['druxtRouter']!] as Record<string, number> | undefined : undefined
  return state
}

standalone('router', '/en/recipes/borscht-with-pork-ribs', ['<link rel="canonical"', 'Borscht with pork ribs</title>'], () => {
  // A 302 end to end needs a Redirect module entry, which the example backend has none of, so Drupal's own status is covered by the unit tests.
  it('holds no redirect in the payload of a route that has none', async () => {
    const state = routerState(await (await fetch('/en/recipes/borscht-with-pork-ribs', { headers: { accept: 'text/html' } })).text())
    expect(state).toBeDefined()
    expect(state).toHaveProperty('route')
    // devalue writes undefined as -1.
    expect(state!.redirect ?? -1).toBe(-1)
  })

  // The router's record of the route, in the payload: pathnames only, never Decoupled Router's links on the backend.
  it('carries no backend origin in the router\'s state', async () => {
    const host = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').host
    const html = await (await fetch('/en/recipes/borscht-with-pork-ribs', { headers: { accept: 'text/html' } })).text()
    const data = payloadValues(html)
    // devalue's flat array: every value the router's state reaches, followed through its indexes.
    const reached = new Set<number>()
    const walk = (index: number) => {
      if (reached.has(index) || typeof index !== 'number' || index < 0) return
      reached.add(index)
      const value = data[index]
      if (value && typeof value === 'object') for (const child of Object.values(value)) if (typeof child === 'number') walk(child)
    }
    const pinia = data.findIndex((x) => x && typeof x === 'object' && 'druxtRouter' in x)
    walk((data[pinia] as Record<string, number>)['druxtRouter']!)
    const values = [...reached].map((index) => data[index])
    expect(values).toContain('/en/recipes/borscht-with-pork-ribs')
    expect(values.filter((value) => typeof value === 'string' && value.includes(host))).toEqual([])
    expect(values.filter((value) => value && typeof value === 'object' && ('jsonapi' in value || 'canonical' in value))).toEqual([])
  })

  it('points the canonical link at this site, not at the backend', async () => {
    const html = await (await fetch('/en/recipes/borscht-with-pork-ribs', { headers: { accept: 'text/html' } })).text()
    const href = /<link[^>]*rel="canonical"[^>]*href="([^"]*)"/.exec(html)?.[1] ?? /<link[^>]*href="([^"]*)"[^>]*rel="canonical"/.exec(html)?.[1]
    expect(href).toBeDefined()
    expect(href!.startsWith(new URL(url('/')).origin)).toBe(true)
    expect(href).toContain('/en/recipes/borscht-with-pork-ribs')
    expect(new URL(href!).host).not.toBe(new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').host)
  })

  it('redirects an unclean path to its clean path, permanently', async () => {
    const response = await fetch('/recipes/borscht-with-pork-ribs', { redirect: 'manual' })
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('/en/recipes/borscht-with-pork-ribs')
  })

  // Umami's front page is `/node`, a view Decoupled Router calls the home path. English is served under `/en`.
  it('redirects the front page\'s alias to its language\'s prefixed root, permanently', async () => {
    for (const path of ['/node', '/en/node']) {
      const response = await fetch(path, { redirect: 'manual' })
      expect(response.status).toBe(301)
      expect(response.headers.get('location')).toBe('/en')
    }
  })

  it('answers an unresolved path with a 404 that keeps Drupal\'s text out of the status and the backend out of the body', async () => {
    const host = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').host

    const json = await fetch('/nothing-here-at-all', { redirect: 'manual' })
    expect(json.status).toBe(404)
    const error = await json.json() as { statusCode: number, statusMessage: string, message: string }
    expect(error).toMatchObject({ statusCode: 404, statusMessage: 'Not Found', message: 'Unable to resolve path /nothing-here-at-all.' })
    expect(JSON.stringify(error)).not.toContain(host)

    const response = await fetch('/nothing-here-at-all', { redirect: 'manual', headers: { accept: 'text/html' } })
    expect(response.status).toBe(404)
    expect(response.statusText).toBe('Not Found')
    const html = await response.text()
    // Nuxt's error page: the reason phrase in the title and the heading, Drupal's text only in the message.
    expect(html).toContain('<title>404 - Not Found | Nuxt</title>')
    expect(html).toMatch(/<h2[^>]*>Not Found<\/h2>/)
    expect(html).toMatch(/<p[^>]*>Unable to resolve path \/nothing-here-at-all\.<\/p>/)
    // The public runtime config names the backend on purpose: nothing else may.
    const scripts = [...page(html).querySelectorAll('script')].map((script) => script.textContent || '')
    const config = scripts.filter((text) => text.startsWith('window.__NUXT__={};window.__NUXT__.config='))
    expect(config).toHaveLength(1)
    const named = (text: string): number => text.split(host).length - 1
    expect(named(config[0]!)).toBeGreaterThan(0)
    expect(named(html)).toBe(named(config[0]!))
  })
})
