import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { bundledWrapper, placed } from './blocks-proofs'
import { readPayload } from './payload'

/** The modules whose default output, with no wrapper, renders in full, which the list names for a site to theme. */
const DEFAULT_OUTPUT = ['DruxtBlockRegion', 'DruxtBreadcrumb', 'DruxtEntity', 'DruxtField', 'DruxtMenu', 'DruxtView']

// The out-of-the-box rule under nuxt dev, where a missing wrapper is listed in the development tools, never inline.
describe('@druxt/blocks under nuxt dev', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/blocks', import.meta.url)),
    dev: true,
    server: true,
    setupTimeout: 300_000,
    // @druxt/schema, which @druxt/entity installs, generates every schema before the dev server answers.
    serverStartTimeout: 240_000,
  })

  // The development tools' missing-wrapper list is filled in the browser from each module's payload entry: an entry
  // that resolved DruxtWrapper with wrapper names to offer is listed. The same rule, applied to every block the server
  // rendered, finds none, and each block resolved its plugin's bundled wrapper.
  it('lists no placed block, and no module a block hands off to, as missing a wrapper, in every region', async () => {
    for (const [path, prefix] of [['/en', 'en'], ['/es', 'es'], ['/en/recipes/borscht-with-pork-ribs', 'en']] as const) {
      const html = await $fetch<string>(path)
      const data = readPayload(html).data as Record<string, { is?: string, options?: string[] }>
      const blocks = Object.entries(data).filter(([key]) => key.startsWith('druxt:DruxtBlock:'))
      expect(blocks.length, path).toBeGreaterThan(10)
      expect(blocks.filter(([, entry]) => entry.is === 'DruxtWrapper' && !!entry.options?.length).map(([key]) => key), path).toEqual([])
      // Every module on the page, the ones blocks hand off to included. The list names only those whose own default
      // output renders in full, for a site to theme: a region, the menu, the breadcrumb, an entity and its fields, and the view of a view's route.
      const listed = Object.entries(data).filter(([key, entry]) => key.startsWith('druxt:') && entry?.is === 'DruxtWrapper' && !!entry.options?.length)
      const components = [...new Set(listed.map(([key]) => key.split(':')[1]!))]
      expect(components.filter((name) => !DEFAULT_OUTPUT.includes(name)), path).toEqual([])
      expect(components, path).toEqual(expect.arrayContaining(['DruxtBlockRegion', 'DruxtMenu']))
      const table = await placed(html, prefix)
      expect(table.map((block) => [block.id, block.wrapper]), path).toEqual(table.map((block) => [block.id, bundledWrapper(block.plugin)]))
      expect(html, path).not.toMatch(/Missing (?:default slot|Vue template|wrapper)|druxt-debug|DruxtDevelTemplate/)
    }
  })
})
