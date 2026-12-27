// cspell:ignore costillas cerdo (a Spanish recipe path)
import { expect, it } from 'vitest'
import { $fetch } from '@nuxt/test-utils/e2e'
import { textOf } from '../html'
import { copies, readPayload } from './payload'
import { standalone } from './standalone'

/** The crumbs as the page renders them: each item's text, its link, and whether it is the current page. */
const crumbs = (html: string): Array<[string, string | undefined, boolean]> => {
  const list = /<nav[^>]*druxt-breadcrumb[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] || ''
  return [...list.matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)].map((match) => {
    const href = /href="([^"]*)"/.exec(match[2]!)?.[1]
    const text = textOf(match[2]!)
    return [text, href, match[1]!.includes('aria-current="page"')]
  })
}

standalone('breadcrumb', '/en/recipes/borscht-with-pork-ribs', ['druxt-breadcrumb'], () => {
  it('renders Home, Recipes, then the recipe\'s title as the current page', async () => {
    const html = await $fetch<string>('/en/recipes/borscht-with-pork-ribs')
    expect(crumbs(html)).toEqual([
      ['Home', '/en', false],
      ['Recipes', '/en/recipes', false],
      ['Borscht with pork ribs', undefined, true],
    ])
  })

  it('renders the Spanish trail under /es', async () => {
    const html = await $fetch<string>('/es/recipes/borscht-con-costillas-de-cerdo')
    // The path source's home crumb is the one default, 'Home', without a homeLabel per langcode. The Spanish Recipes
    // page keeps the English alias.
    expect(crumbs(html)).toEqual([
      ['Home', '/es', false],
      ['Recetas', '/es/recipes', false],
      ['Borscht con costillas de cerdo', undefined, true],
    ])
  })

  it('sends no prerender copy of the trail from a server render', async () => {
    const html = await $fetch<string>('/en/recipes/borscht-with-pork-ribs')
    expect(Object.keys(readPayload(html).data as object).some((key) => key.startsWith('druxt:DruxtBreadcrumb:'))).toBe(true)
    expect(copies(html)).toEqual([])
  })
})
