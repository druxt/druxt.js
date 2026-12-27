import { expect, it } from 'vitest'
import { $fetch, fetch } from '@nuxt/test-utils/e2e'
import { copies, namesBackend, page, readPayload, strings } from './payload'

const backend = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888')
const isBackend = namesBackend(backend)

/** The main menu's links, and whether each is in the active trail, as the page renders them. */
const links = (html: string): Array<[string, boolean]> => [...page(html).querySelectorAll('nav.druxt-menu--main li > a')]
  .map((a) => [a.textContent!.trim(), a.parentElement!.classList.contains('druxt-menu__item--active-trail')])

/** A request the fixture's server made to Drupal, and the status Drupal answered with. */
interface Request { url: string, status?: number }

/** The requests made since the last call. */
const requests = async (): Promise<Request[]> => (await $fetch<{ requests: Request[] }>('/api/requests')).requests

/** Drops every held read, the menu source `auto` resolved to with them, and the request record. */
export const clearHeld = async (): Promise<void> => {
  expect((await fetch('/api/_druxt/cache/clear', { method: 'POST', headers: { 'X-Druxt-Secret': 'standalone-secret' } })).status).toBe(204)
  await requests()
}

/** The checks both fixtures make, whichever source the menu reads. */
export const menuProofs = (source: 'linkset' | 'jsonapi_menu_items') => {
  it('renders Umami\'s main menu, with Recipes in the active trail on /en/recipes', async () => {
    const html = await $fetch<string>('/en/recipes')
    expect(links(html)).toEqual(expect.arrayContaining([['Home', false], ['Recipes', true]]))
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Recipes<\/a>/)
  })

  // Detection asks the source for the menu, and the read takes that answer: one answer from the source used, and none
  // from the other, for every render of the language until a cache clear.
  it(`reads the menu through ${source} alone, and holds it for later renders`, async () => {
    await clearHeld()
    await $fetch<string>('/en/recipes')
    await $fetch<string>('/en/articles')
    const made = await requests()
    const statuses = (path: string) => made.filter((request) => request.url.includes(path)).map((request) => request.status)
    const linkset = statuses('/system/menu/main/linkset')
    const menuItems = statuses('/jsonapi/menu_items/main')
    if (source === 'linkset') {
      expect(linkset).toEqual([200])
      expect(menuItems).toEqual([])
    } else {
      // The backend has no linkset endpoint: detection's one refused probe, then JSON:API Menu Items.
      expect(linkset).toEqual([404])
      expect(menuItems).toEqual([200])
    }
  })

  it('sends the menu store in the payload, so hydration reads nothing, and no backend URL', async () => {
    const html = await $fetch<string>('/en/recipes')
    const payload = readPayload(html)
    const data = payload.data as Record<string, unknown>
    const pinia = payload.pinia as Record<string, unknown>
    expect(Object.keys(data)).toContain('druxt:DruxtMenu:en:["main",0,0,null,null,0]:wrapper')
    expect(strings(pinia.druxtMenu).filter((text) => text === '/en/recipes')).not.toHaveLength(0)
    // The router's record holds pathnames only, so nothing in the payload names the backend.
    expect(strings(payload).filter(isBackend)).toEqual([])
    const nav = page(html).querySelector('nav.druxt-menu--main')
    expect(nav?.querySelectorAll('a').length).toBeGreaterThan(0)
    expect(isBackend(nav!.outerHTML)).toBe(false)
  })

  it('sends no prerender copy of the menu from a server render', async () => {
    const html = await $fetch<string>('/en/recipes')
    expect(Object.keys(readPayload(html).data as object).some((key) => key.startsWith('druxt:DruxtMenu:'))).toBe(true)
    expect(copies(html)).toEqual([])
  })

  it('renders the Spanish menu under /es', async () => {
    const html = await $fetch<string>('/es/recipes')
    expect(links(html).map(([title]) => title)).toEqual(expect.arrayContaining(['Inicio', 'Recetas']))
  })
}
