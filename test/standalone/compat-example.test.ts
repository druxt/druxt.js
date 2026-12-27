import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { page } from './payload'

/**
 * The 1.x druxt-site example on Nuxt 4 through @druxt/compat, its theme and example pages the 1.x files: the four
 * pages its 1.x end-to-end suite checked render as 1.x rendered them. The home page and the Spanish front page
 * exercise the site wrapper, the block mixin, fetch() and $store in a block, and the menus. The wrappers page
 * exercises fetch() and $store in a page, and the entity wrappers. The custom-module page exercises a 1.x custom
 * module on fetch() and $store, rendering entities through the theme's card wrappers.
 */
describe('the druxt-site example on @druxt/compat', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../../examples/druxt-site', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  const texts = (document: Document, selector: string) => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim())

  it('renders the home page: the language block, the account menu, the page title and the header menu', async () => {
    const document = page(await $fetch<string>('/en'))
    expect(texts(document, '.druxt-block--language-block li')).toEqual(['English', 'Spanish'])
    expect(texts(document, 'nav.druxt-menu--account li')).toEqual(['Log in'])
    // 1.x showed the page title on the front page, as it ignored block visibility. 2.x honours Umami's rule that
    // hides the title block on the front page, so the region is not rendered.
    expect(document.querySelector('.region-page_title')).toBeNull()
    const header = document.querySelector('.region-header')?.textContent || ''
    for (const link of ['Articles', 'Recipes']) expect(header).toContain(link)
  })

  // The page's own copy is the backend's and differs between Umami versions, so the regions are what is checked.
  it('renders the Spanish front page at /es, in Spanish', async () => {
    const document = page(await $fetch<string>('/es'))
    // The router asks Drupal under `/es`, so Drupal names this the front page, as it does `/en`. The title block is
    // hidden there. Asked unprefixed, Drupal resolved `/es` in English, and called it no front page.
    expect(document.querySelector('.region-page_title')).toBeNull()
    const header = document.querySelector('.region-header')?.textContent || ''
    for (const link of ['Inicio', 'Artículos', 'Recetas']) expect(header).toContain(link)
  })

  it('renders the wrappers page: a page on fetch() and $store, and the entity with and without its wrapper', async () => {
    const document = page(await $fetch<string>('/examples/wrappers'))
    expect(document.querySelector('h1')?.textContent).toBe('DruxtWrapper examples')
    const details = [...document.querySelectorAll('details')]
    expect(details).toHaveLength(4)
    // The entities rendered inside the details bring their own headings, so the page's four are looked for by text.
    expect(texts(document, 'h2')).toEqual(expect.arrayContaining([
      'DruxtEntity default',
      'DruxtEntity with wrapper disabled',
      'DruxtEntity using template injection, default wrapper',
      'DruxtEntity using template injection with wrapper enabled',
    ]))
    expect(details[2]!.querySelector('pre code')?.textContent).toContain('"type": "node--page"')
    expect(details[3]!.querySelector('pre code')?.textContent).toContain('"type": "node--page"')
  })

  it('renders the custom-module page: a 1.x custom module on fetch() and $store, with the theme\'s cards', async () => {
    const document = page(await $fetch<string>('/examples/custom-module'))
    expect(document.querySelector('h1')?.textContent).toBe('Custom module: DruxtCardGrid')
    const cards = document.querySelector('.druxt-card-grid')?.children.length || 0
    expect(cards).toBeGreaterThan(0)
    expect(cards).toBeLessThanOrEqual(6)
  })
})
