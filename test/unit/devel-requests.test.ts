import { afterEach, describe, expect, it, vi } from 'vitest'
import { DruxtClient } from '../../packages/client/src'
import { DRUXT_API_BASE } from '../../packages/core/src/routes'
import { captureRequests, requestKind, setRequestRecorder } from '../../packages/core/src/runtime/devel/utils/requests'
import type { DruxtRequestRecord } from '../../packages/core/src/runtime/devel/utils/requests'
import { BASE_URL, drupal } from './fake-drupal'

describe('captureRequests()', () => {
  it('records a response Drupal omitted resources from as partial, with Drupal\'s reason', async () => {
    const detail = 'Some resources have been omitted because of insufficient authorization.'
    const { fetch } = drupal({ 'GET /jsonapi/view/view': { data: [], meta: { omitted: { detail, links: {} } } }, 'GET /jsonapi/node/page': { data: [] } })
    const client = new DruxtClient(BASE_URL, { fetch })
    const records: DruxtRequestRecord[] = []
    setRequestRecorder(client, (record) => records.push(record))
    captureRequests(client, () => 0)
    await client.request('/jsonapi/view/view')
    await client.request('/jsonapi/node/page')
    expect(records.map((record) => [record.path, record.partial])).toEqual([['/jsonapi/view/view', detail], ['/jsonapi/node/page', undefined]])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('records when a request started, however long its body took to read', async () => {
    // A clock the test moves: the request starts at 100, its headers arrive at 150 and its body ends at 400.
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const body = '{"data":[]}'
    const fetch = async () => {
      clock = 150
      return Object.assign(new Response(body, { status: 200, headers: { 'content-type': 'application/vnd.api+json' } }), { text: async () => { clock = 400; return body } })
    }
    const client = new DruxtClient(BASE_URL, { fetch })
    const records: DruxtRequestRecord[] = []
    setRequestRecorder(client, (record) => records.push(record))
    captureRequests(client, () => 0)
    clock = 100
    await client.request('/jsonapi/node/page')
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ start: 100, duration: 50 })
  })

  it('records a request whose body could not be read as it records one with no response: with no status', async () => {
    const fetch = async () => new Response(new ReadableStream({ pull(controller) { controller.error(new TypeError('terminated')) } }), { status: 200 })
    const client = new DruxtClient(BASE_URL, { fetch })
    const records: DruxtRequestRecord[] = []
    setRequestRecorder(client, (record) => records.push(record))
    captureRequests(client, () => 0)
    await expect(client.request('/jsonapi/node/page')).rejects.toThrow('terminated')
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ kind: 'jsonapi', path: '/jsonapi/node/page', source: 'network' })
    expect(records[0]!.status).toBeUndefined()
  })
})

describe('requestKind()', () => {
  // Every route Druxt serves under DRUXT_API_BASE, then Drupal's own requests, each at the JSON:API endpoint a site
  // may set: Drupal's default, and `/api`, which DRUXT_API_BASE sits under.
  const kinds: [string, string][] = [
    [`${DRUXT_API_BASE}/schema/node--page--default--view`, 'schema'],
    [`${DRUXT_API_BASE}/schema/es/node--page--default--view`, 'schema'],
    [`${DRUXT_API_BASE}/date-formats/-`, 'date-formats'],
    [`${DRUXT_API_BASE}/date-formats/es`, 'date-formats'],
    [`${DRUXT_API_BASE}/blocks/olivero/-`, 'other'],
    [`${DRUXT_API_BASE}/blocks/-/es/olivero_branding`, 'other'],
    [`${DRUXT_API_BASE}/auth/token`, 'other'],
    [`${DRUXT_API_BASE}/auth/logout`, 'other'],
    [`${DRUXT_API_BASE}/cache/clear`, 'other'],
    [`${DRUXT_API_BASE}/template`, 'other'],
    [`${DRUXT_API_BASE}/prerender.json`, 'other'],
    ['{endpoint}/entity_view_display/entity_view_display?filter[bundle]=page', 'schema'],
    ['{endpoint}/entity_form_display/entity_form_display', 'schema'],
    ['{endpoint}/field_config/field_config', 'schema'],
    ['{endpoint}/date_format/date_format', 'date-formats'],
    ['{endpoint}', 'jsonapi'],
    ['{endpoint}/node/page?page[limit]=3', 'jsonapi'],
    [`${BASE_URL}{endpoint}/node/page`, 'jsonapi'],
    [`${BASE_URL}/es{endpoint}/node/page`, 'jsonapi'],
    ['/sites/default/files/2026-11/oatmeal.jpg', 'other'],
    [`${BASE_URL}/sites/default/files/styles/large/public/oatmeal.jpg?itok={endpoint}`, 'other'],
    ['/oauth/userinfo', 'other'],
    // A query's values name nothing: only the path says what a request is for.
    ['{endpoint}/node/page?filter[path]=/field_config/example', 'jsonapi'],
    ['{endpoint}/node/page?filter[alias]=/date_format/short', 'jsonapi'],
    ['/router/translate-path?path=/guides/date_format/short', 'other'],
    ['/router/translate-path?path=/guides/entity_view_display/x', 'other'],
    [`/router/translate-path?path=${DRUXT_API_BASE}/schema/x`, 'other'],
    // The endpoint is a whole path segment, wherever Drupal is served from.
    ['{endpoint}ary/status', 'other'],
    ['{endpoint}-backup/status', 'other'],
    ['/drupal/es{endpoint}/node/page', 'jsonapi'],
    ['/drupal{endpoint}', 'jsonapi'],
  ]

  for (const endpoint of ['/jsonapi', '/api']) {
    it.each(kinds.map(([url, kind]) => [url.replaceAll('{endpoint}', endpoint), kind]))(`reads %s as %s, with JSON:API at ${endpoint}`, (url, kind) => {
      expect(requestKind(url, endpoint)).toBe(kind)
    })
  }
})
