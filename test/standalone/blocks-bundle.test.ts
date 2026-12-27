import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { $fetch, useTestContext } from '@nuxt/test-utils/e2e'
import { standalone } from './standalone'

/** Every file of the browser's bundle, as the production build wrote it. */
const chunks = (dir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'public/_nuxt')): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  return entry.isDirectory() ? chunks(path) : [path]
})

standalone('blocks-bundle', '/', ['Site branding'], () => {
  it('answers one placement by its machine name, with its theme', async () => {
    const body = await $fetch<{ theme: string, placement: { attributes: { drupal_internal__id: string } } }>('/api/_druxt/blocks/-/-/umami_branding')
    expect(body.theme).toBe('umami')
    expect(body.placement.attributes.drupal_internal__id).toBe('umami_branding')
  })

  it('writes no placement\'s uuid or machine name into the browser\'s bundle', async () => {
    const placements = await $fetch<Array<{ id: string, attributes: { drupal_internal__id: string } }>>('/api/_druxt/blocks/umami/-')
    expect(placements.length).toBeGreaterThan(5)
    const files = chunks()
    expect(files.length).toBeGreaterThan(0)
    const bundle = files.map((file) => readFileSync(file, 'utf8')).join('\n')
    expect(placements.filter((placement) => bundle.includes(placement.id)).map((placement) => placement.id)).toEqual([])
    // The machine names, less the one the page names in its own template.
    const names = placements.map((placement) => placement.attributes.drupal_internal__id).filter((name) => name !== 'umami_branding')
    expect(names.filter((name) => bundle.includes(name))).toEqual([])
  })
})
