// Replays what the recorded site answered against the Umami preset with this repository's overlay, as
// decoupled-drupal-mock's docs/overlays.md shows. A failure means the overlay misses something the site does.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createMock } from 'decoupled-drupal-mock'
import { loadOverlay } from 'decoupled-drupal-mock/node'
import { comparable } from 'decoupled-drupal-mock/testing'
import umami, { dir } from 'decoupled-drupal-mock-umami'

// The recordings, by path: `new URL()` on import.meta.url is rewritten by Vite, so the directory is named instead.
const overlays = resolve(import.meta.dirname, '../.mock-overlays')

/** A recorded answer, as the overlay tool keeps it in the oracle. */
interface Recorded {
  request: string
  status: number
  body: unknown
}

// The build writes this placeholder for the site's address, so the mock answers under it too.
const SITE = 'https://drupal.invalid'

// The overlay alone on the preset, as it was recorded. The site was recorded with `jsonapi.debug` on, which the
// build needs, so its answers list what they leave out, and this engine answers as it does.
const drupal = createMock(umami(), {
  baseUrl: SITE,
  jsonapi: { debug: true },
  extensions: [loadOverlay(dir, resolve(overlays, 'views-recipes-difficulty.json.gz'))],
})

// The mock's build records each View's routes without a query. The queried recipes requests are answered from this
// same oracle, by the extension in test/nuxt/views-recorded-filters.test.ts, so a replay of them would compare the
// oracle with itself.
const isServedFromOracle = ({ request }: Recorded): boolean => /^(?:\/en)?\/jsonapi\/views\/recipes\/[^/?]+\?/.test(request)

// The mock answers a route with no language prefix from the default language's recording, links and all, so its
// links name /en where Drupal's do not. That is the mock's, not the overlay's.
const isUnprefixedView = ({ request }: Recorded): boolean => request === '/jsonapi/views/recipes/page_1'

// The overlay was recorded on a new install of Drupal 11.5.1, and the preset's site was upgraded to it. A new
// install has the Default Admin theme's blocks where the preset has Claro's, and its default user display has no
// `member_for` component. Those answers are the install's, not the overlay's.
const newInstalls = new Set([
  '/en/jsonapi/block/block/ac94f948-e2b5-45f1-8204-740525bfb55d?fields[block--block]=plugin,region,settings,theme',
  '/en/jsonapi/block/block?fields[block--block]=theme',
  '/en/jsonapi/block/block?filter[plugin]=system_main_block&page[limit]=1&fields[block--block]=theme',
  '/en/jsonapi/block/block?filter[status]=true',
  '/en/jsonapi/block/block?page[limit]=1&fields[block--block]=',
  '/en/jsonapi/entity_view_display/entity_view_display?filter[drupal_internal__id]=user.user.default',
  '/en/jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id',
])
const isNewInstalls = ({ request }: Recorded): boolean => newInstalls.has(decodeURIComponent(request))

const oracle = JSON.parse(gunzipSync(readFileSync(resolve(overlays, 'oracle/views-recipes-difficulty.json.gz'))).toString()) as Recorded[]

describe('the views-recipes-difficulty overlay', () => {
  const answers = oracle.filter((entry) => !isServedFromOracle(entry) && !isUnprefixedView(entry) && !isNewInstalls(entry))

  it('has answers to replay, and sets aside only the ones named above', () => {
    expect(answers.length).toBeGreaterThan(0)
    expect(oracle.filter(isNewInstalls)).toHaveLength(newInstalls.size)
  })

  it.each(answers.map((entry) => [entry.request, entry] as const))('%s', (_request, entry) => {
    const answer = drupal.handle('GET', entry.request)
    expect(answer.status).toBe(entry.status)
    // `comparable` sets aside what Drupal salts afresh on every answer.
    if (typeof entry.body !== 'string') expect(comparable(answer.body)).toEqual(comparable(entry.body))
  })
})
