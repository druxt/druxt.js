// cspell:ignore Menú cuenta usuario (a Spanish block label) languageswitcher (Umami's block machine name)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { $fetch, fetch, useTestContext } from '@nuxt/test-utils/e2e'
import { bundledWrapper, placed } from './blocks-proofs'
import { copies, page, readPayload } from './payload'
import { standalone } from './standalone'

/** Every file of the production build's output, the server's and the browser's. */
const built = (dir = useTestContext().nuxt!.options.nitro.output!.dir!): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : built(path)
  return /\.(?:m?js|html)$/.test(entry.name) ? [path] : []
})

/** A request the fixture's server made to Drupal, and the status Drupal answered with. */
interface Request { url: string, status?: number }

/** The requests made since the last call. */
const requests = async (): Promise<Request[]> => (await $fetch<{ requests: Request[] }>('/api/requests')).requests

standalone('blocks', '/en', ['druxt-block'], () => {
  it('renders the header region\'s main menu, no empty branding, and the pre-header\'s language switcher', async () => {
    const html = await $fetch<string>('/en')
    // Branding's parts come from the site settings Drupal publishes, which this backend does not: no element at all.
    expect(html).not.toContain('druxt-block--system-branding-block')
    const main = /<nav[^>]*druxt-menu--main[\s\S]*?<\/nav>/.exec(html)?.[0] || ''
    expect(main).toContain('>Home<')
    // The main menu sits in the header's menu block: the nearest block element around its nav is that block's.
    expect(page(html).querySelector('nav.druxt-menu--main')?.closest('.druxt-block')?.className).toBe('druxt-block druxt-block--system-menu-block')
    const switcher = /<ul class="druxt-language-switcher">([\s\S]*?)<\/ul>/.exec(html)?.[1] || ''
    expect([...switcher.matchAll(/>([^<]+)<\/a>/g)].map((match) => match[1])).toEqual(['English', 'Spanish'])
    expect(switcher).toMatch(/hreflang="en"[^>]*aria-current="true"|aria-current="true"[^>]*hreflang="en"/)
  })

  it('makes one placements read per theme and prefix, held for later renders', async () => {
    expect((await fetch('/api/_druxt/cache/clear', { method: 'POST', headers: { 'X-Druxt-Secret': 'standalone-secret' } })).status).toBe(204)
    await requests()
    await $fetch<string>('/en')
    await $fetch<string>('/en/recipes')
    await $fetch<string>('/es')
    await $fetch<string>('/es/recipes')
    // Every placements read, prefixed or not: the first render of each prefix reads once, and the rest are held.
    const reads = (await requests()).filter((request) => request.url.includes('/jsonapi/block/block'))
    expect(reads.map((request) => [new URL(request.url).pathname, new URL(request.url).searchParams.get('filter[theme]'), request.status])).toEqual([
      ['/en/jsonapi/block/block', 'umami', 200],
      ['/es/jsonapi/block/block', 'umami', 200],
    ])
  })

  it('sends no prerender copy of the placements from a server render, for a region or a block read by id', async () => {
    const html = await $fetch<string>('/en')
    const keys = Object.keys(readPayload(html).data as object)
    expect(keys.some((key) => key.startsWith('druxt:DruxtBlockRegion:'))).toBe(true)
    // The fixture's block by id, outside any region.
    expect(keys.some((key) => key.startsWith('druxt:DruxtBlock:') && key.includes('"umami_disclaimer"'))).toBe(true)
    expect(copies(html)).toEqual([])
  })

  it('renders Spanish labels under /es', async () => {
    const html = await $fetch<string>('/es')
    const main = /<nav[^>]*druxt-menu--main[\s\S]*?<\/nav>/.exec(html)?.[0] || ''
    expect(main).toContain('>Inicio<')
    expect(main).not.toContain('>Home<')
    // A block's label in Spanish, from the Spanish placements: the account menu's.
    expect(html).toContain('aria-label="Menú de cuenta de usuario"')
    expect(/<ul class="druxt-language-switcher">[\s\S]*?<\/ul>/.exec(html)?.[0]).toMatch(/hreflang="es"[^>]*aria-current="true"|aria-current="true"[^>]*hreflang="es"/)
  })

  // Production lists no missing wrapper anywhere: every placed block shows it has one by what it renders, through the
  // wrapper its plugin's default names. A block with nothing to show renders no element: the silent four, when Drupal
  // has nothing for them, the branding, as this backend publishes no site settings, and a menu block with no links.
  it('renders every placed block through its bundled wrapper, with output in its element', async () => {
    const table = async (path: string, prefix: string) => (await placed(await $fetch<string>(path), prefix)).map((block) => {
      expect(block.wrapper, block.id).toBe(bundledWrapper(block.plugin))
      return [block.id, block.rendered === null ? 'none' : block.rendered ? 'output' : 'empty']
    })
    expect(await table('/en', 'en')).toEqual([
      ['umami_languageswitcher', 'output'],
      ['umami_account_menu', 'output'],
      ['umami_branding', 'none'],
      ['umami_main_menu', 'output'],
      ['umami_messages', 'none'],
      ['umami_help', 'none'],
      ['umami_local_tasks', 'none'],
      ['umami_banner_home', 'output'],
      ['umami_views_block__promoted_items_block_1', 'output'],
      // The page, through the fixture's router wrapper.
      ['umami_content', 'output'],
      ['umami_views_block__recipe_collections_block', 'output'],
      ['umami_footer_promo', 'output'],
      // Umami's footer menu has no links on this backend: no element, its shown label included.
      ['umami_footer', 'none'],
      ['umami_disclaimer', 'output'],
    ])
    // A recipe: the home page's banner and promoted items are hidden, and the breadcrumb and page title shown.
    expect(await table('/en/recipes/borscht-with-pork-ribs', 'en')).toEqual([
      ['umami_languageswitcher', 'output'],
      ['umami_account_menu', 'output'],
      ['umami_branding', 'none'],
      ['umami_main_menu', 'output'],
      ['umami_messages', 'none'],
      ['umami_help', 'none'],
      ['umami_local_tasks', 'none'],
      ['umami_breadcrumbs', 'output'],
      ['umami_page_title', 'output'],
      ['umami_content', 'output'],
      ['umami_views_block__recipe_collections_block', 'output'],
      ['umami_footer_promo', 'output'],
      ['umami_footer', 'none'],
      ['umami_disclaimer', 'output'],
    ])
    const output = built().map((file) => readFileSync(file, 'utf8')).join('\n')
    expect(output.length).toBeGreaterThan(0)
    expect(output).not.toContain('Missing default slot')
  })
})
