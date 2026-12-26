import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DruxtClient } from '../../packages/client/src'
import { DruxtRouter } from '../../packages/router/src/runtime/router'
import { routeBlocks } from '../../packages/router/src/runtime/utils/devtools-route'
import type { DruxtDevtoolsBlock } from '@druxt/core/runtime'
import { BASE_URL, drupal, translatePath } from './fake-drupal'

// A real Decoupled Router response, recorded from the Umami demo backend for `/node/1`. Its `jsonapi.pathPrefix` is the
// JSON:API path, `jsonapi`, not a language.
const recorded = JSON.parse(readFileSync(new URL('./fixtures/translate-path-node-1.json', import.meta.url), 'utf8')).data

/** A block's items, which a route block holds as pairs. */
const items = (block: DruxtDevtoolsBlock | undefined): Record<string, unknown> | undefined => (block?.type === 'pairs' ? block.items : undefined)

/** The route the router resolves from the recorded response. */
const resolve = async () => {
  const { fetch } = drupal({ 'GET /router/translate-path?path=/node/1': translatePath(recorded) })
  return new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch }) }).getRoute('/node/1')
}

describe('the router\'s Route section', () => {
  it('shows the path, the entity Drupal resolved it to with its id and uuid, and an empty prefix for the default language', async () => {
    expect(routeBlocks('/node/1', await resolve())).toEqual([{ type: 'pairs', items: {
      'path': '/node/1',
      'resolved path': '/en/recipes/deep-mediterranean-quiche',
      'entity type': 'node--recipe',
      'entity id': '1',
      'entity uuid': '9cd5cfab-fe24-4773-88e1-56123bcbc9bc',
      'language prefix': '',
    } }])
  })

  it('shows the URL\'s language prefix, not the JSON:API path', async () => {
    expect(items(routeBlocks('/es/node/1', await resolve(), 'es')[0])).toMatchObject({ 'language prefix': 'es' })
    expect(JSON.stringify(routeBlocks('/node/1', await resolve()))).not.toContain('"jsonapi"')
  })

  it('shows a failed lookup\'s error, with empty fields for what it never resolved', () => {
    expect(items(routeBlocks('/missing', { error: { statusCode: 404, message: 'Not Found' } })[0])).toEqual({ 'path': '/missing', 'resolved path': '', 'entity type': '', 'entity uuid': '', 'language prefix': '', 'error': '404 Not Found' })
  })
})
