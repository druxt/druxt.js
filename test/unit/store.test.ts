// cspell:ignore fieldsets (JSON:API's sparse fieldsets)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { DruxtClient } from '../../packages/client/src'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import { useDruxtRouterStore } from '../../packages/router/src/runtime/store'
import { useDruxtSchemaStore } from '../../packages/schema/src/runtime/store'
import { BASE_URL, drupal, index, individual, json, requested } from './fake-drupal'
import type { Call } from './fake-drupal'
import { INHERITED_KEYS, UNKEPT_KEYS, watchBuiltIns } from '../inherited'

const page = { type: 'node--page', id: 'p1', attributes: { title: 'About' }, relationships: { uid: { data: { type: 'user--user', id: 'u1' } } } }
const user = { type: 'user--user', id: 'u1', attributes: { name: 'editor' } }

const storeFor = () => {
  const { fetch, calls } = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    'GET /jsonapi/node/page/p1': { data: page },
    'GET /jsonapi/node/page/p1?include=uid': { data: page, included: [user] },
  })
  const client = new DruxtClient(BASE_URL, { fetch })
  const pinia = createPinia()
  // Core's Pinia plugin gives every store the client as `this.$druxt`.
  pinia.use(() => ({ $druxt: markRaw(client) }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
  return { calls, store: useDruxtStore() }
}

describe('useDruxtStore().getResource()', () => {
  it('throws on an empty type or id, naming it, before any request', async () => {
    const { calls, store } = storeFor()
    await expect(store.getResource({ type: 'node--page', id: '' })).rejects.toThrow(TypeError)
    await expect(store.getResource({ type: 'node--page', id: '' })).rejects.toThrow('getResource() needs an id')
    await expect(store.getResource({ type: '', id: 'p1' })).rejects.toThrow('getResource() needs a type')
    expect(calls).toHaveLength(0)
  })

  it('answers a sparse request from a full request for the same resource still in flight, with no second request', async () => {
    const { calls, store } = storeFor()
    const [full, sparse] = await Promise.all([
      store.getResource({ type: 'node--page', id: 'p1' }),
      store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } }),
    ])
    expect(requested(calls).filter((r) => !r.endsWith('/jsonapi'))).toEqual(['GET /jsonapi/node/page/p1'])
    expect(sparse.data?.attributes).toEqual(full.data?.attributes)
  })

  it('reads an include given as an array, as its query type allows', async () => {
    const { calls, store } = storeFor()
    const result = await store.getResource({ type: 'node--page', id: 'p1', query: { include: ['uid'] } })
    expect(requested(calls).filter((r) => !r.endsWith('/jsonapi'))).toEqual(['GET /jsonapi/node/page/p1?include=uid'])
    expect(result.included?.map((resource) => resource.id)).toEqual(['u1'])
  })

  /** A store on a fake Drupal that answers sparse fieldsets as Drupal does. */
  const sparseStoreFor = (reply = individual(page, [user])) => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--page', 'user--user']), 'GET /jsonapi/node/page/p1': reply })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { calls, store: useDruxtStore(), resources: () => requested(calls).filter((r) => !r.endsWith('/jsonapi')).map(decodeURIComponent) }
  }

  it('shares one failed request between readers with the same query, and repeats it for neither', async () => {
    const { store, resources } = sparseStoreFor(() => json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500))
    const query = { fields: { 'node--page': 'title' } }
    const [first, second] = await Promise.all([store.getResource({ type: 'node--page', id: 'p1', query }), store.getResource({ type: 'node--page', id: 'p1', query })])
    expect(first.error?.statusCode).toBe(500)
    expect(second.error?.statusCode).toBe(500)
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=title'])
  })

  it('shares one failed request for the fields a stored copy lacks, too', async () => {
    // Drupal answers the title, and fails once it is asked for the author.
    const failing = (call: Call) => (new URL(call.url).searchParams.get('fields[node--page]') || '').split(',').includes('uid')
      ? json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500)
      : (individual(page, [user]) as (call: Call) => Response)(call)
    const { store, resources } = sparseStoreFor(failing)
    await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } })
    const query = { fields: { 'node--page': 'title,uid' } }
    const [first, second] = await Promise.all([store.getResource({ type: 'node--page', id: 'p1', query }), store.getResource({ type: 'node--page', id: 'p1', query })])
    expect(first.error?.statusCode).toBe(500)
    expect(second.error?.statusCode).toBe(500)
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=title', 'GET /jsonapi/node/page/p1?fields[node--page]=uid'])
  })

  // A query with the flat key the READMEs show. Read as no fieldset at all, the sparse answer was stored as the
  // complete resource, and every later read was given that copy with no request.
  it('stores a read with a flat fields key as a partial copy, and reads the resource when all of it is asked for', async () => {
    const { store, resources } = sparseStoreFor()
    await store.getResource({ type: 'node--page', id: 'p1', query: { 'fields[node--page]': 'title' } })
    await store.getResource({ type: 'node--page', id: 'p1' })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=title', 'GET /jsonapi/node/page/p1'])
  })

  it('reads a resource with an empty fieldset as a partial copy with no fields, and asks only once', async () => {
    const { store, resources } = sparseStoreFor()
    const query = { fields: { 'node--page': '' } }
    const bare = await store.getResource({ type: 'node--page', id: 'p1', query })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]='])
    expect(bare._druxt_partial).toBeDefined()
    expect(Object.keys({ ...bare.data?.attributes, ...bare.data?.relationships })).toEqual([])
    // A field the copy lacks is read, and the empty fieldset is then answered from the store.
    const titled = await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } })
    expect(titled.data?.attributes).toEqual({ title: 'About' })
    await store.getResource({ type: 'node--page', id: 'p1', query })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=', 'GET /jsonapi/node/page/p1?fields[node--page]=title'])
  })

  it('waits on a sparse request in flight, then asks only for the fields it lacks', async () => {
    const { store, resources } = sparseStoreFor()
    const [, both] = await Promise.all([
      store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } }),
      store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title,uid' } } }),
    ])
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=title', 'GET /jsonapi/node/page/p1?fields[node--page]=uid'])
    expect(both.data?.attributes).toEqual({ title: 'About' })
    expect(Object.keys(both.data?.relationships || {})).toEqual(['uid'])
  })

  it('does not wait on a request in flight when the store already holds what it asks for', async () => {
    const { store, resources } = sparseStoreFor()
    await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } })
    const pending = store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'uid' } } })
    const held = store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } })
    // Answered from the store before the request in flight for another field settles.
    expect(await Promise.race([held.then(() => 'held'), pending.then(() => 'pending')])).toBe('held')
    expect((await held).data?.attributes).toEqual({ title: 'About' })
    await pending
    expect(resources()).toHaveLength(2)
  })

  it('reports a refused or missing resource as error, with no data, and does not store it', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page']),
      'GET /jsonapi/node/page/denied': () => json({ errors: [{ status: '403', title: 'Forbidden', detail: 'Secret backend detail.' }] }, 403),
      'GET /jsonapi/node/page/p1': { data: page },
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const denied = await store.getResource({ type: 'node--page', id: 'denied' })
    expect(denied.error?.statusCode).toBe(403)
    expect(denied.error?.message).toBe('Forbidden')
    expect(denied.error?.message).not.toContain('http')
    expect(JSON.stringify(denied.error)).not.toContain('Secret')
    expect(denied.data).toBeUndefined()
    const missing = await store.getResource({ type: 'node--page', id: 'gone' })
    expect(missing.error?.statusCode).toBe(404)
    expect(missing.data).toBeUndefined()
    expect(store.resources['node--page']?.denied).toBeUndefined()
    expect((await store.getResource({ type: 'node--page', id: 'p1' })).error).toBeUndefined()
  })

  it('gives a failed read the standard reason phrase for its status, in place of the one Drupal sent', async () => {
    const answer = (status: number, statusText: string) => () => new Response(JSON.stringify({ errors: [{ status: String(status) }] }), { status, statusText, headers: { 'Content-Type': 'application/vnd.api+json' } })
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page']),
      'GET /jsonapi/node/page/denied': answer(403, 'Not allowed for you'),
      'GET /jsonapi/node/page/odd': answer(499, 'Odd'),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    expect((await store.getResource({ type: 'node--page', id: 'denied' })).error).toEqual({ statusCode: 403, message: 'Forbidden' })
    expect((await store.getResource({ type: 'node--page', id: 'odd' })).error).toEqual({ statusCode: 499, message: 'Request failed' })
  })

  it('returns data with no error once a later request for the same id succeeds', async () => {
    let allowed = false
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page']),
      'GET /jsonapi/node/page/p1': () => allowed ? json({ data: page }) : json({ errors: [{ title: 'Forbidden' }] }, 403),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    expect((await store.getResource({ type: 'node--page', id: 'p1' })).error?.statusCode).toBe(403)
    allowed = true
    const retry = await store.getResource({ type: 'node--page', id: 'p1' })
    expect(retry.error).toBeUndefined()
    expect(retry.data).toEqual(page)
  })

  it('loads a resource with its includes', async () => {
    const { calls, store } = storeFor()
    const resource = await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(resource.data).toEqual(page)
    expect(resource.included).toEqual([user])
    expect(requested(calls)).toContain('GET /jsonapi/node/page/p1?include=uid')
  })
})

describe('useDruxtStore() merging', () => {
  it('merges a resource into the stored one: the newer value wins, arrays are replaced and null overrides', () => {
    const { store } = storeFor()
    const first = {
      type: 'node--page',
      id: 'p2',
      attributes: { title: 'Old', tags: ['a', 'b'], body: { value: 'Text', format: 'basic_html' }, summary: 'Kept' },
      relationships: { uid: { data: { type: 'user--user', id: 'u1' } } },
    }
    const second = {
      type: 'node--page',
      id: 'p2',
      attributes: { title: 'New', tags: ['c'], body: { value: 'Changed' } },
      relationships: { uid: { data: null } },
    }
    store.addResource({ resource: { data: first as never } })
    store.addResource({ resource: { data: second as never } })
    const { data } = store.resources['node--page']!.p2!.undefined!
    expect(data.attributes).toEqual({ title: 'New', tags: ['c'], body: { value: 'Changed', format: 'basic_html' }, summary: 'Kept' })
    expect(data.relationships).toEqual({ uid: { data: null } })
  })

  it('does not share nested objects with the resource it was given', () => {
    const { store } = storeFor()
    const resource = { data: { type: 'node--page', id: 'p3', attributes: { body: { value: 'Text' } } } }
    store.addResource({ resource: resource as never })
    resource.data.attributes.body.value = 'Mutated'
    expect(store.resources['node--page']!.p3!.undefined!.data.attributes).toEqual({ body: { value: 'Text' } })
  })

  it('replaces a stored collection\'s data, not appending to it', () => {
    const { store } = storeFor()
    const collection = (ids: string[]) => ({ data: ids.map((id) => ({ type: 'node--page', id })), links: { self: { href: `${BASE_URL}/jsonapi/node/page` } } })
    store.addCollection({ type: 'node--page', hash: '_default', collection: collection(['p1', 'p2']) as never })
    store.addCollection({ type: 'node--page', hash: '_default', collection: collection(['p3']) as never })
    expect(store.collections['node--page']!._default!.undefined!.data).toEqual([{ type: 'node--page', id: 'p3' }])
  })

  it('stores a collection under a stable key for its query, ignoring fields and includes', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page']),
      'GET /jsonapi/node/page?filter%5Bstatus%5D=1': { data: [], links: { self: { href: `${BASE_URL}/jsonapi/node/page?filter%5Bstatus%5D=1` } } },
      'GET /jsonapi/node/page?filter%5Bstatus%5D=1&fields%5Bnode--page%5D=title': { data: [], links: { self: { href: `${BASE_URL}/jsonapi/node/page?filter%5Bstatus%5D=1` } } },
    })
    const client = new DruxtClient(BASE_URL, { fetch })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(client) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    await store.getCollection({ type: 'node--page', query: { filter: { status: '1' } } })
    await store.getCollection({ type: 'node--page', query: { filter: { status: '1' }, fields: { 'node--page': 'title' } } })
    const keys = Object.keys(store.collections['node--page']!)
    expect(keys).toHaveLength(1)
    // ohash's digest() of the query's JSON, pinned so a change of format is seen.
    // cspell:disable-next-line
    expect(keys[0]).toBe('vVRjH5QpwekARUuNPy9PHBwxO9fJWTqatv9NvCik2wQ')
    store.flushCollection({ type: 'node--page', query: { filter: { status: '1' } } })
    expect(store.collections['node--page']).toEqual({})
  })

  it('keeps a collection for each of two queries that differ in a flat key given before a nested one', async () => {
    const row = (id: string, title: string) => ({ type: 'node--page', id, attributes: { title } })
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--page']),
      'GET /jsonapi/node/page': (call) => json({ data: [new URL(call.url).searchParams.get('filter[c][condition][path]') === 'status' ? row('p1', 'Published') : row('p2', 'Promoted')] }),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const query = (path: string) => ({ 'filter[c][condition][path]': path, 'filter': { c: { condition: { value: '1' } } } })
    const published = await store.getCollection({ type: 'node--page', query: query('status') })
    const promoted = await store.getCollection({ type: 'node--page', query: query('promote') })
    expect({
      published: published.data.map((item) => item.attributes?.title),
      promoted: promoted.data.map((item) => item.attributes?.title),
      requests: requested(calls).filter((request) => !request.endsWith('/jsonapi')).map(decodeURIComponent),
    }).toEqual({
      published: ['Published'],
      promoted: ['Promoted'],
      requests: [
        'GET /jsonapi/node/page?filter[c][condition][path]=status&filter[c][condition][value]=1',
        'GET /jsonapi/node/page?filter[c][condition][path]=promote&filter[c][condition][value]=1',
      ],
    })
  })
})

describe('useDruxtStore().peekResource() and peekResources()', () => {
  it('reads a held resource under its prefix with no request, and undefined for one the store does not hold', async () => {
    const { calls, store } = storeFor()
    await store.getResource({ type: 'node--page', id: 'p1', query: 'include=uid' })
    const before = calls.length
    expect(store.peekResource({ type: 'node--page', id: 'p1' })).toMatchObject({ id: 'p1', attributes: { title: 'About' } })
    // An included resource is held too.
    expect(store.peekResource({ type: 'user--user', id: 'u1' })).toMatchObject({ attributes: { name: 'editor' } })
    expect(store.peekResource({ type: 'node--page', id: 'p1', prefix: 'es' })).toBeUndefined()
    expect(store.peekResource({ type: 'node--page', id: 'missing' })).toBeUndefined()
    expect(calls).toHaveLength(before)
  })

  it('lists every held resource of a type, under the prefix or else under the one it is held under', () => {
    const { store } = storeFor()
    store.addResource({ prefix: 'en', resource: { data: { type: 'user--user', id: 'u1', attributes: { name: 'English' } } as never } })
    store.addResource({ prefix: 'es', resource: { data: { type: 'user--user', id: 'u1', attributes: { name: 'Spanish' } } as never } })
    store.addResource({ prefix: 'es', resource: { data: { type: 'user--user', id: 'u2', attributes: { name: 'Only Spanish' } } as never } })
    expect(store.peekResources({ type: 'user--user', prefix: 'en' }).map((user) => user.attributes?.name)).toEqual(['English', 'Only Spanish'])
    expect(store.peekResources({ type: 'node--page' })).toEqual([])
  })
})

describe('useDruxtStore() seeding and links', () => {
  const pageWithLinks = {
    type: 'node--page',
    id: 'p1',
    links: { self: { href: `${BASE_URL}/jsonapi/node/page/p1` } },
    attributes: { title: 'About' },
    relationships: { uid: { data: { type: 'user--user', id: 'u1' }, links: { self: { href: `${BASE_URL}/jsonapi/node/page/p1/relationships/uid` }, related: { href: `${BASE_URL}/jsonapi/node/page/p1/uid` } } } },
  }

  /** A store on a fake Drupal that answers sparse fieldsets, with its resource requests. */
  const sparseSite = () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--page', 'user--user', 'media--image', 'file--file', 'taxonomy_term--tags']),
      'GET /jsonapi/node/page/p1': individual({ ...page, attributes: { title: 'About', body: { value: 'Body' } } }, [user]),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { store: useDruxtStore(), pinia, resources: () => requested(calls).filter((r) => !r.endsWith('/jsonapi')).map(decodeURIComponent) }
  }

  it('records a resource seeded as partial by its own fields: a read of another field fetches, a seeded one does not', async () => {
    const { store, resources } = sparseSite()
    // A view's row: a bare self link, and only the fields the view selected.
    store.addResource({ resource: { data: { type: 'node--page', id: 'p1', links: { self: { href: `${BASE_URL}/jsonapi/node/page/p1` } }, attributes: { title: 'About' } } as never }, partial: true })
    expect((await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } })).data?.attributes?.title).toBe('About')
    expect(resources()).toEqual([])
    const body = await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'body' } } })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=body'])
    expect(body.data?.attributes).toEqual({ title: 'About', body: { value: 'Body' } })
  })

  it('stores a partial resource with no self link, keyed by its type and id', async () => {
    const { store, resources } = sparseSite()
    store.addResource({ resource: { data: { type: 'node--page', id: 'p1', attributes: { title: 'About' } } as never }, partial: true })
    expect(store.peekResource({ type: 'node--page', id: 'p1' })?.attributes).toEqual({ title: 'About' })
    await store.getResource({ type: 'node--page', id: 'p1' })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1'])
  })

  it('seeds a collection\'s rows as partial, and its includes at any depth as full, whatever its self link\'s query', async () => {
    const { store, resources } = sparseSite()
    const media = { type: 'media--image', id: 'm1', attributes: { name: 'Borscht' }, relationships: { field_media_image: { data: { type: 'file--file', id: 'f1' } } } }
    const file = { type: 'file--file', id: 'f1', attributes: { uri: { url: '/files/borscht.jpg' } } }
    const term = { type: 'taxonomy_term--tags', id: 't1', attributes: { name: 'Soup', path: { alias: '/tags/soup' } } }
    const row = { type: 'node--page', id: 'p1', attributes: { title: 'About' }, relationships: { field_media: { data: { type: 'media--image', id: 'm1' } }, field_tags: { data: [{ type: 'taxonomy_term--tags', id: 't1' }] } } }
    store.addCollection({ type: 'node--page', hash: 'view', partial: true, collection: { data: [row], included: [media, file, term], links: { self: { href: `${BASE_URL}/jsonapi/views/recipes/page_1?include=field_media.field_media_image,field_tags&fields[file--file]=uri&fields[taxonomy_term--tags]=name` } } } as never })

    // The second-level include, through the first, and a label formatter's sparse read of a term: from the store.
    const read = await store.getResource({ type: 'media--image', id: 'm1', query: { include: 'field_media_image' } })
    expect(read.included).toEqual([file])
    expect((await store.getResource({ type: 'file--file', id: 'f1' })).data).toEqual(file)
    expect((await store.getResource({ type: 'taxonomy_term--tags', id: 't1', query: { fields: { 'taxonomy_term--tags': 'name,path' } } })).data).toEqual(term)
    expect(resources()).toEqual([])
    // The row is partial: a field the view did not select is fetched.
    await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'body' } } })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=body'])
  })

  it('keeps no backend link on a resource, its relationships or a collection, so the payload names no backend', async () => {
    const { store } = sparseSite()
    await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    store.addResource({ resource: { data: pageWithLinks as never, links: { self: { href: `${BASE_URL}/jsonapi/node/page/p1` } }, jsonapi: { version: '1.1', meta: { links: { self: { href: 'https://jsonapi.org/format/1.1/' } } } } } as never })
    store.addCollection({ type: 'node--page', hash: '_default', collection: { data: [pageWithLinks], included: [{ ...user, links: { self: { href: `${BASE_URL}/jsonapi/user/user/u1` } } }], links: { self: { href: `${BASE_URL}/jsonapi/node/page` }, next: { href: `${BASE_URL}/jsonapi/node/page?page%5Boffset%5D=50` } } } as never })
    const payload = JSON.stringify(store.$state)
    expect(payload).not.toContain(BASE_URL)
    expect(payload).not.toContain('"links"')
    // Positive control: the content is there.
    expect(payload).toContain('About')
    expect(store.peekResource({ type: 'node--page', id: 'p1' })?.relationships?.uid).toEqual({ data: { type: 'user--user', id: 'u1' } })
  })

  it('keeps what Drupal omitted, as its reason and the types and ids, without the links that name the backend', () => {
    const { store } = sparseSite()
    const omitted = { detail: 'Some resources have been omitted because of insufficient authorization.', links: { help: { href: 'https://www.drupal.org/docs/8/modules/json-api/filtering' }, 'item--a': { href: `${BASE_URL}/en/jsonapi/taxonomy_term/tags/t9`, meta: { rel: 'item', detail: 'The \'access content\' permission is required.' } } } }
    store.addResource({ resource: { data: { type: 'node--page', id: 'p1', attributes: { title: 'About' } }, meta: { omitted } } as never })
    store.addCollection({ type: 'node--page', hash: '_default', collection: { data: [{ type: 'node--page', id: 'p1' }], meta: { count: 1, omitted } } as never })
    const payload = JSON.stringify(store.$state)
    expect(payload).not.toContain(BASE_URL)
    expect(payload).not.toContain('drupal.org')
    const expected = { detail: omitted.detail, resources: [{ type: 'taxonomy_term--tags', id: 't9' }] }
    expect(store.resources['node--page']!.p1!.undefined!.meta).toEqual({ omitted: expected })
    expect(store.collections['node--page']!._default!.undefined!.meta).toEqual({ count: 1, omitted: expected })
  })

  it('reads what Drupal omitted against the client\'s own JSON:API path, and gives it through peekMeta()', () => {
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { endpoint: '/api', fetch: drupal({}).fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const omitted = { detail: 'Denied.', links: { 'item--a': { href: `${BASE_URL}/en/api/taxonomy_term/tags/t9` } } }
    store.addResource({ resource: { data: { type: 'node--page', id: 'p1', attributes: {} }, meta: { omitted } } as never, prefix: 'en' })
    expect(store.peekMeta({ type: 'node--page', id: 'p1', prefix: 'en' })).toEqual({ omitted: { detail: 'Denied.', resources: [{ type: 'taxonomy_term--tags', id: 't9' }] } })
    expect(store.peekMeta({ type: 'node--page', id: 'p1' })).toBeUndefined()
  })

  it('reads no include Drupal already denied when it answers a stored resource\'s includes', async () => {
    const { store, resources } = sparseSite()
    const omitted = { detail: 'Denied.', links: { 'item--a': { href: `${BASE_URL}/jsonapi/user/user/u1` } } }
    store.addResource({ resource: { data: { ...page, attributes: { title: 'About' } }, meta: { omitted } } as never })
    await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid', fields: { 'node--page': 'title,uid' } } })
    expect(resources().filter((r) => r.includes('/user/user/'))).toEqual([])
  })

  /** A store on a Drupal that denies the page's author until `grant()`. */
  const deniedSite = () => {
    let granted = false
    const omitted = { detail: 'Denied.', links: { 'item--a': { href: `${BASE_URL}/jsonapi/user/user/u1` } } }
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page', 'user--user']),
      'GET /jsonapi/node/page/p1': () => json(granted ? { data: page, included: [user] } : { data: page, meta: { omitted } }),
      'GET /jsonapi/user/user/u1': () => json({ data: user }),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const authors = async () => (await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })).included?.map((resource) => resource.id) ?? []
    return { store, authors, grant: () => { granted = true } }
  }

  it('forgets what Drupal denied when the cache is cleared, so an include since granted is answered from the store too', async () => {
    const { store, authors, grant } = deniedSite()
    expect(await authors()).toEqual([])
    grant()
    store.clearCache()
    expect(await authors()).toEqual(['u1'])
    // The same read again, from the store.
    expect(await authors()).toEqual(['u1'])
  })

  it('forgets a denial once the resource itself is stored, and keeps it through a flush of another resource', async () => {
    const { store, authors } = deniedSite()
    expect(await authors()).toEqual([])
    store.flushResource({ type: 'node--article' })
    expect(await authors()).toEqual([])
    store.addResource({ resource: { data: user } as never })
    expect(await authors()).toEqual(['u1'])
  })

  it('returns the stored shape, without links, from a read a flush overtook', async () => {
    const { store } = sparseSite()
    const read = store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    store.flushResource({})
    const result = await read
    expect(result.data?.attributes?.title).toBe('About')
    expect(JSON.stringify(result)).not.toContain(BASE_URL)
    expect(result).not.toHaveProperty('links')
  })

  // Drupal leaves `included` out of a document that includes nothing. A read from the store has the same shape, so
  // a page rendered on the server from a fresh read hydrates from a stored one without a difference.
  // A listing leaves a row in the store with a few fields and its relationships. The read for the row's own page asks
  // for more, so it goes to Drupal with its includes. Reading each related resource first, one by one, was wasted: the
  // one request brings them all.
  it('reads a stored resource that lacks asked fields in one request, with its includes, and none for each related resource', async () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--page', 'user--user']),
      'GET /jsonapi/node/page/p1?include=uid&fields%5Bnode--page%5D=body': { data: { ...page, attributes: { body: 'Text' } }, included: [user] },
    })
    const client = new DruxtClient(BASE_URL, { fetch })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(client) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    store.addResource({ resource: { data: page }, query: { fields: { 'node--page': 'title,uid' } } })

    const result = await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid', fields: { 'node--page': 'title,body,uid' } } })
    expect(requested(calls).filter((r) => !r.endsWith('/jsonapi')).map((r) => decodeURIComponent(r))).toEqual(['GET /jsonapi/node/page/p1?include=uid&fields[node--page]=body'])
    expect(result.included?.map((item) => item.id)).toEqual(['u1'])
    expect(result.data?.attributes).toMatchObject({ title: 'About', body: 'Text' })
  })

  it('leaves included out of a read that includes nothing, fresh or stored', async () => {
    const lone = { type: 'node--page', id: 'p8', attributes: { title: 'Alone' }, relationships: { field_tags: { data: [] } } }
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page', 'taxonomy_term--tags']),
      'GET /jsonapi/node/page/p8': individual(lone as never, []),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const fresh = await store.getResource({ type: 'node--page', id: 'p8' })
    const stored = await store.getResource({ type: 'node--page', id: 'p8' })
    expect('included' in fresh).toBe(false)
    expect('included' in stored).toBe(false)
    expect(JSON.stringify(stored)).toBe(JSON.stringify(fresh))
  })

  // As in 1.x, a site's `resource.included.map()` holds for a read that asks for an include and gets none.
  it('answers included as an empty list to a read whose include brings nothing, fresh or stored', async () => {
    const lone = { type: 'node--page', id: 'p8', attributes: { title: 'Alone' }, relationships: { field_tags: { data: [] } } }
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page', 'taxonomy_term--tags']),
      'GET /jsonapi/node/page/p8': individual(lone as never, []),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const fresh = await store.getResource({ type: 'node--page', id: 'p8', query: { include: 'field_tags' } })
    const stored = await store.getResource({ type: 'node--page', id: 'p8', query: { include: 'field_tags' } })
    expect(fresh.included).toEqual([])
    expect(stored.included).toEqual([])
    expect(JSON.stringify(stored)).toBe(JSON.stringify(fresh))
  })

  // Drupal takes a UUID a client supplies, and checks it within the entity type alone.
  it('tells two included resources that share an id apart by their type', async () => {
    const media = { type: 'media--image', id: 'shared', attributes: { name: 'Borscht' } }
    const term = { type: 'taxonomy_term--tags', id: 'shared', attributes: { name: 'Soup' } }
    const both = { type: 'node--page', id: 'p9', attributes: { title: 'Both' }, relationships: { field_media: { data: { type: 'media--image', id: 'shared' } }, field_tags: { data: [{ type: 'taxonomy_term--tags', id: 'shared' }] } } }
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page', 'media--image', 'taxonomy_term--tags']),
      'GET /jsonapi/node/page/p9': individual(both as never, [media, term] as never),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const read = await useDruxtStore().getResource({ type: 'node--page', id: 'p9', query: { include: 'field_media,field_tags' } })
    expect(read.included?.map((o) => [o.type, o.attributes?.name])).toEqual([['media--image', 'Borscht'], ['taxonomy_term--tags', 'Soup']])
  })

  it('returns an overtaken read\'s own includes, not what a later read stored', async () => {
    const { store } = sparseSite()
    const read = store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    store.flushResource({})
    store.addResource({ resource: { data: { type: 'user--user', id: 'u1', attributes: { display_name: 'Renamed since' } } as never } })
    const result = await read
    expect(result.included).toEqual([user])
    expect(JSON.stringify(result)).not.toContain(BASE_URL)
  })

  // The read waits for its includes. A flush in that wait empties the store, so the fields it holds decide nothing.
  it('asks again for every field it was asked for when a flush empties the store during a read of the missing ones', async () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--page', 'user--user']),
      'GET /jsonapi/node/page/p1': individual({ ...page, attributes: { title: 'About', body: { value: 'Body' } } }, [user]),
      'GET /jsonapi/user/user/u1': individual(user),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    store.addResource({ resource: { data: { type: 'node--page', id: 'p1', attributes: { title: 'About' }, relationships: { uid: { data: { type: 'user--user', id: 'u1' } } } } as never }, partial: true })
    const read = store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid', fields: { 'node--page': 'title,uid,body' } } })
    store.flushResource({})
    const result = await read
    const asked = requested(calls).map(decodeURIComponent).filter((r) => r.includes('/node/page/p1'))
    // The first read asked only for the field the store lacked. The flush overtook it, so it is read again in full.
    expect(asked).toHaveLength(2)
    expect(asked[1]).toContain('fields[node--page]=title,uid,body')
    expect(Object.keys(result.data?.attributes || {}).sort()).toEqual(['body', 'title'])
  })

  // A restored store has no record of what Drupal denied, but the parent's own `meta.omitted` still names it.
  it('asks for no include that a restored parent lists as omitted, and reads one that is stored', async () => {
    const seeded = sparseSite()
    const parent = { type: 'node--page', id: 'p1', attributes: { title: 'About' }, relationships: { uid: { data: { type: 'user--user', id: 'u1' } } } }
    seeded.store.addResource({ resource: { data: parent as never, meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: { 'item--a': { href: `${BASE_URL}/jsonapi/user/user/u1`, meta: { detail: 'Denied.' } } } } } } as never })
    const state = JSON.parse(JSON.stringify(seeded.store.$state))
    expect(JSON.stringify(state)).toContain('"omitted"')

    const restored = sparseSite()
    restored.store.$patch(state)
    await restored.store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    await restored.store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(restored.resources().filter((r) => r.includes('/user/'))).toEqual([])
    restored.store.addResource({ resource: { data: user as never } })
    expect((await restored.store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })).included).toEqual([user])
  })

  it('tells partial from full after the payload is restored into a new store', async () => {
    const seeded = sparseSite()
    seeded.store.addResource({ resource: { data: { type: 'node--page', id: 'p1', attributes: { title: 'About' } } as never }, partial: true })
    seeded.store.addResource({ resource: { data: { type: 'user--user', id: 'u1', attributes: { name: 'editor' } } as never } })
    const state = JSON.parse(JSON.stringify(seeded.store.$state))

    const restored = sparseSite()
    restored.store.$patch(state)
    await restored.store.getResource({ type: 'user--user', id: 'u1', query: { fields: { 'user--user': 'name,mail' } } })
    expect(restored.resources()).toEqual([])
    await restored.store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title,body' } } })
    expect(restored.resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=body'])
  })
})

describe('useDruxtStore() bypassCache and the process cache', () => {
  const recipe = { type: 'node--recipe', id: 'r1', attributes: { title: 'Quiche' }, relationships: { field_media_image: { data: { type: 'media--image', id: 'm1' } } } }
  const media = { type: 'media--image', id: 'm1', attributes: { name: 'Fresh media' } }

  /** A store whose client answers the recipe, and records the read options its reads were given. */
  const bypassStoreFor = (answers: Array<() => Promise<Response>> = []) => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image']),
      'GET /jsonapi/node/recipe/r1': individual(recipe, [media]),
    })
    let turn = 0
    const deferred = async (input: string, init?: RequestInit) => (answers.length && !String(input).endsWith('/jsonapi') ? answers[turn++ % answers.length]!() : fetch(input, init))
    const client = new DruxtClient(BASE_URL, { fetch: deferred })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(client) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { calls, client, store: useDruxtStore() }
  }

  it('a bypass reaches the client, so the server process cache is skipped too, and is its own request', async () => {
    const { client, store } = bypassStoreFor()
    const read = vi.spyOn(client, 'getResource')
    const list = vi.spyOn(client, 'getCollection')
    await store.getResource({ type: 'node--recipe', id: 'r1' })
    await store.getResource({ type: 'node--recipe', id: 'r1', bypassCache: true })
    expect(read).toHaveBeenCalledTimes(2)
    expect(read.mock.calls[0]![4]).toEqual({ bypassCache: false })
    expect(read.mock.calls[1]![4]).toEqual({ bypassCache: true })
    await store.getCollection({ type: 'node--recipe', bypassCache: true }).catch(() => undefined)
    expect(list.mock.calls[0]![3]).toEqual({ bypassCache: true })
  })

  it('an ordinary request that resolves after a bypass does not replace its answer', async () => {
    // An ordinary read and a bypass in flight at once, answered in the opposite order to the one they started in.
    const pending: Array<() => void> = []
    const answer = (title: string) => () => new Promise<Response>((resolve) => pending.push(() => resolve(json({ data: { ...recipe, attributes: { title } } }))))
    const { store } = bypassStoreFor([answer('Stale'), answer('Fresh')])
    const ordinary = store.getResource({ type: 'node--recipe', id: 'r1' })
    const bypass = store.getResource({ type: 'node--recipe', id: 'r1', bypassCache: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(pending).toHaveLength(2)
    pending[1]!()
    expect((await bypass).data?.attributes?.title).toBe('Fresh')
    pending[0]!()
    await ordinary
    expect(store.peekResource({ type: 'node--recipe', id: 'r1' })?.attributes?.title).toBe('Fresh')
  })

  it('an ordinary collection request that resolves after a bypass does not replace its answer', async () => {
    const pending: Array<() => void> = []
    const answer = (fresh: boolean) => () => new Promise<Response>((resolve) => pending.push(() => resolve(json({ data: [recipe], meta: { fresh } }))))
    const { store } = bypassStoreFor([answer(false), answer(true)])
    const ordinary = store.getCollection({ type: 'node--recipe' })
    const bypass = store.getCollection({ type: 'node--recipe', bypassCache: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(pending).toHaveLength(2)
    pending[1]!()
    expect((await bypass).meta).toEqual({ fresh: true })
    pending[0]!()
    await ordinary
    expect(store.collections['node--recipe']!._default!.undefined!.meta).toEqual({ fresh: true })
  })

  // 0.26.0's `druxt/storeResource` (#1019): Drupal's answer to a save is newer than every request already started.
  describe('storeResource()', () => {
    const titled = (title: string) => ({ ...recipe, attributes: { ...recipe.attributes, title } })
    const stored = (id = 'r1') => useDruxtStore().peekResource({ type: 'node--recipe', id })?.attributes?.title

    it('a request that started before it does not replace what it stored', async () => {
      const pending: Array<() => void> = []
      const answer = (title: string) => () => new Promise<Response>((resolve) => pending.push(() => resolve(json({ data: titled(title) }))))
      const { store } = bypassStoreFor([answer('Older'), answer('Older')])
      const ordinary = store.getResource({ type: 'node--recipe', id: 'r1' })
      const bypass = store.getResource({ type: 'node--recipe', id: 'r1', bypassCache: true })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(pending).toHaveLength(2)

      // As a save does with Drupal's answer.
      store.storeResource({ resource: { data: titled('Saved') as never } })
      expect(stored()).toBe('Saved')
      pending[0]!()
      pending[1]!()
      expect((await ordinary).data?.attributes?.title).toBe('Saved')
      expect((await bypass).data?.attributes?.title).toBe('Saved')
      expect(stored()).toBe('Saved')
    })

    it('a request that starts after it is stored as before, and no resource stores nothing', async () => {
      const { store } = bypassStoreFor([async () => json({ data: titled('Newer') })])
      store.storeResource({ resource: { data: titled('Saved') as never } })
      await store.getResource({ type: 'node--recipe', id: 'r1', bypassCache: true })
      expect(stored()).toBe('Newer')
      store.storeResource({ resource: {} as never })
      expect(stored()).toBe('Newer')
    })

    it('a collection that started before it does not replace what it stored', async () => {
      let release: () => void = () => {}
      const other = { ...titled('Other'), id: 'r2' }
      const list = () => new Promise<Response>((resolve) => { release = () => resolve(json({ data: [titled('Older'), other], links: { self: { href: `${BASE_URL}/jsonapi/node/recipe` } } })) })
      const { store } = bypassStoreFor([list])
      const collection = store.getCollection({ type: 'node--recipe' })
      await new Promise((resolve) => setTimeout(resolve, 0))

      store.storeResource({ resource: { data: titled('Saved') as never } })
      release()
      await collection

      // The saved resource stays, and the rest of the collection is stored.
      expect(stored()).toBe('Saved')
      expect(stored('r2')).toBe('Other')
      expect((await store.getCollection({ type: 'node--recipe' })).data.map((row) => row.attributes?.title)).toEqual(['Saved', 'Other'])
    })

    it('an include that started before it does not replace what it stored', async () => {
      let release: () => void = () => {}
      const parent = { type: 'node--article', id: 'parent', attributes: { title: 'Parent' }, relationships: { field_recipe: { data: { type: 'node--recipe', id: 'r1' } } } }
      const read = () => new Promise<Response>((resolve) => { release = () => resolve(json({ data: parent, included: [titled('Older')], links: { self: { href: `${BASE_URL}/jsonapi/node/article/parent?include=field_recipe` } } })) })
      const { store } = bypassStoreFor([read])
      const request = store.getResource({ type: 'node--article', id: 'parent', query: { include: 'field_recipe' } })
      await new Promise((resolve) => setTimeout(resolve, 0))

      store.storeResource({ resource: { data: titled('Saved') as never } })
      release()
      await request

      expect(stored()).toBe('Saved')
      expect(store.peekResource({ type: 'node--article', id: 'parent' })?.attributes?.title).toBe('Parent')
    })

    it('a flush forgets it, so a request that starts after the flush is stored', async () => {
      const { store } = bypassStoreFor([async () => json({ data: titled('After the flush') })])
      store.storeResource({ resource: { data: titled('Saved') as never } })
      store.flushResource({})
      await store.getResource({ type: 'node--recipe', id: 'r1' })
      expect(stored()).toBe('After the flush')
    })
  })

  it('a bypass returns only the includes the fresh response has', async () => {
    const { store } = bypassStoreFor()
    // A stored copy that still relates to media Drupal has since removed from the recipe.
    store.addResource({ resource: { data: { type: 'media--image', id: 'removed', attributes: {} } as never } })
    store.addResource({ resource: { data: { ...recipe, relationships: { field_media_image: { data: { type: 'media--image', id: 'removed' } } } } as never } })
    const resource = await store.getResource({ type: 'node--recipe', id: 'r1', query: { include: 'field_media_image' }, bypassCache: true })
    expect((resource.included || []).map((item) => item.id)).toEqual(['m1'])
  })
})

describe('useDruxtStore() rebuilding includes from stored resources', () => {
  const fields = { 'node--page': 'title,field_content', 'paragraph--text': 'field_text', 'paragraph--image': 'field_media', 'media--image': 'name' }
  const seeded = () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--page', 'paragraph--text', 'paragraph--image', 'media--image']) })
    const client = new DruxtClient(BASE_URL, { fetch })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(client) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const add = (data: Record<string, unknown>) => store.addResource({ resource: { data } as never, query: { fields: { [data.type as string]: fields[data.type as keyof typeof fields] } } })
    add({ type: 'node--page', id: 'n1', attributes: { title: 'Page' }, relationships: { field_content: { data: [{ type: 'paragraph--text', id: 't1' }, { type: 'paragraph--image', id: 'i1' }] } } })
    add({ type: 'paragraph--text', id: 't1', attributes: { field_text: 'Text' } })
    add({ type: 'paragraph--image', id: 'i1', relationships: { field_media: { data: { type: 'media--image', id: 'm1' } } } })
    add({ type: 'media--image', id: 'm1', attributes: { name: 'Image' } })
    return { calls, client, store }
  }

  it('takes from each related resource only the includes its type has, and asks a flushed one for none its fields lack', async () => {
    const { client, store } = seeded()
    const read = vi.spyOn(client, 'getResource').mockRejectedValue(new Error('Drupal answers 400'))
    const query = { include: 'field_content,field_content.field_media', fields }
    const page = await store.getResource({ type: 'node--page', id: 'n1', query })
    // Everything is in the store, so nothing is fetched, and the text paragraph is never asked for a field_media it lacks.
    expect(read).not.toHaveBeenCalled()
    expect((page.included || []).map(({ type, id }) => `${type}:${id}`).sort()).toEqual(['media--image:m1', 'paragraph--image:i1', 'paragraph--text:t1'])

    // A flushed text paragraph is fetched again, without the include its listed fields don't name.
    store.flushResource({ type: 'paragraph--text', id: 't1' })
    read.mockResolvedValue({ data: { type: 'paragraph--text', id: 't1', attributes: { field_text: 'Text' } } } as never)
    await store.getResource({ type: 'node--page', id: 'n1', query })
    expect(read).toHaveBeenCalledTimes(1)
    const [type, id, sent] = read.mock.calls[0]!
    expect([type, id]).toEqual(['paragraph--text', 't1'])
    expect(decodeURIComponent((sent as { getQueryString: () => string }).getQueryString())).not.toMatch(/include=/)
  })

  // The third case of the 1.x rule (#953). A related resource is asked for an include when its fields name the
  // relationship: the case above is the one that leaves the include out.
  it('asks a flushed related resource for the include its fields name', async () => {
    const { client, store } = seeded()
    const image = { type: 'paragraph--image', id: 'i1', relationships: { field_media: { data: { type: 'media--image', id: 'm1' } } } }
    const media = { type: 'media--image', id: 'm1', attributes: { name: 'Image' } }
    const read = vi.spyOn(client, 'getResource').mockResolvedValue({ data: image, included: [media] } as never)
    const query = { include: 'field_content,field_content.field_media', fields }
    store.flushResource({ type: 'paragraph--image', id: 'i1' })
    const page = await store.getResource({ type: 'node--page', id: 'n1', query })
    expect(read).toHaveBeenCalledTimes(1)
    const [type, id, sent] = read.mock.calls[0]!
    expect([type, id]).toEqual(['paragraph--image', 'i1'])
    expect(decodeURIComponent((sent as { getQueryString: () => string }).getQueryString())).toMatch(/(^|&)include=field_media(&|$)/)
    expect((page.included || []).map(({ type, id }) => `${type}:${id}`).sort()).toEqual(['media--image:m1', 'paragraph--image:i1', 'paragraph--text:t1'])
  })

  it('asks for a flushed related resource under the language prefix', async () => {
    const page = { type: 'node--page', id: 'p1', attributes: { title: 'Acerca' }, relationships: { uid: { data: { type: 'user--user', id: 'u1' } } } }
    const user = { type: 'user--user', id: 'u1', attributes: { name: 'editor' } }
    const { fetch, calls } = drupal({
      'GET /es/jsonapi': index('/es', ['node--page', 'user--user']),
      'GET /es/jsonapi/node/page/p1': individual(page as never, [user] as never),
      'GET /es/jsonapi/user/user/u1': individual(user as never),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const read = { type: 'node--page', id: 'p1', prefix: 'es', query: { include: 'uid' } }
    await store.getResource(read)
    store.flushResource({ type: 'user--user', id: 'u1', prefix: 'es' })
    const before = calls.length
    expect((await store.getResource(read)).included?.map((item) => item.id)).toEqual(['u1'])
    expect(requested(calls.slice(before)).map((line) => line.split('?')[0])).toEqual(['GET /es/jsonapi/user/user/u1'])
  })

  it('rebuilds the relationships along a nested include path', async () => {
    const { client, store } = seeded()
    const read = vi.spyOn(client, 'getResource').mockRejectedValue(new Error('Drupal answers 400'))
    const page = await store.getResource({ type: 'node--page', id: 'n1', query: { include: 'field_content.field_media', fields } })
    expect(read).not.toHaveBeenCalled()
    expect((page.included || []).map(({ type, id }) => `${type}:${id}`).sort()).toEqual(['media--image:m1', 'paragraph--image:i1', 'paragraph--text:t1'])
  })
})

describe('useDruxtStore().clearCache()', () => {
  it('empties the other Druxt stores in its Pinia, and makes none that was not there', () => {
    const { store } = storeFor()
    const router = useDruxtRouterStore()
    const schema = useDruxtSchemaStore()
    router.addRoute({ path: '/about', route: { type: 'entity', jsonapi: { resourceName: 'node--page' } } as never })
    schema.$patch({ schemas: { '': { 'node--page--default--view': { id: 'node--page--default--view' } as never } } })
    expect([Object.keys(router.routes), Object.keys(schema.schemas)]).toEqual([['/about'], ['']])

    store.clearCache()

    expect([router.routes, schema.schemas]).toEqual([{}, {}])
    // The views and menu stores were never used, and are not made by the flush.
    expect(Object.keys(getActivePinia()!.state.value).sort()).toEqual(['druxt', 'druxtRouter', 'druxtSchema'])
  })
})

// Rules the 1.x store gained in 0.25.x, which the 2.x store keeps. Each case is a 1.x test's, on the 2.x store.
describe('useDruxtStore() rules carried from 0.25.x', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  /** A store over a fake Drupal, with its client and the requests it sent, the index left out. */
  const storeOver = (routes: Parameters<typeof drupal>[0], fetchOverride?: typeof fetch) => {
    const fake = drupal({ 'GET /jsonapi': index('', ['node--page', 'user--user']), 'GET /es/jsonapi': index('/es', ['node--page', 'user--user']), ...routes })
    const client = new DruxtClient(BASE_URL, { fetch: (fetchOverride || fake.fetch) as never })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(client) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { client, store: useDruxtStore(), sent: () => requested(fake.calls).filter((r) => !r.endsWith('/jsonapi')).map(decodeURIComponent) }
  }
  const row = (id: string, title = id) => ({ type: 'node--page', id, attributes: { title } })

  // 0.25.0 (#789): a flush drops the requests in flight.
  it('drops the requests in flight at a flush: a later read starts its own, and the earlier answers are not stored', async () => {
    const { client, store } = storeOver({})
    const lists: Array<(value: unknown) => void> = []
    const reads: Array<(value: unknown) => void> = []
    const list = vi.spyOn(client, 'getCollection').mockImplementation(() => new Promise((resolve) => lists.push(resolve)) as never)
    const read = vi.spyOn(client, 'getResource').mockImplementation(() => new Promise((resolve) => reads.push(resolve)) as never)
    const firstList = store.getCollection({ type: 'node--page' })
    const firstRead = store.getResource({ type: 'node--page', id: 'p1' })
    await tick()
    store.flushCollection({})
    store.flushResource({})
    const secondList = store.getCollection({ type: 'node--page' })
    const secondRead = store.getResource({ type: 'node--page', id: 'p1' })
    await tick()
    // Neither later read joined the one in flight.
    expect(list).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenCalledTimes(2)

    lists[0]!({ data: [row('p1', 'Before the flush')] })
    reads[0]!({ data: row('p1', 'Before the flush') })
    await Promise.all([firstList, firstRead])
    expect(store.collections).toEqual({})
    expect(store.resources).toEqual({})

    lists[1]!({ data: [row('p1', 'After the flush')] })
    reads[1]!({ data: row('p1', 'After the flush') })
    await Promise.all([secondList, secondRead])
    expect(store.peekResource({ type: 'node--page', id: 'p1' })?.attributes?.title).toBe('After the flush')
    expect(Object.keys(store.collections['node--page'] || {})).toHaveLength(1)
  })

  // 0.25.0 (#789): readers of one collection share a request.
  it('shares one request between identical collection reads, and makes another for any other read', async () => {
    const { client, store } = storeOver({})
    const answers: Array<(value: unknown) => void> = []
    const list = vi.spyOn(client, 'getCollection').mockImplementation(() => new Promise((resolve) => answers.push(resolve)) as never)
    const same = [1, 2, 3].map(() => store.getCollection({ type: 'node--page', query: 'page[limit]=5' }))
    await tick()
    expect(list).toHaveBeenCalledTimes(1)
    const others = [
      store.getCollection({ type: 'node--page', query: 'page[limit]=10' }),
      store.getCollection({ type: 'node--page', query: 'page[limit]=5&include=uid' }),
      store.getCollection({ type: 'user--user', query: 'page[limit]=5' }),
      store.getCollection({ type: 'node--page', query: 'page[limit]=5', prefix: 'es' }),
    ]
    await tick()
    expect(list).toHaveBeenCalledTimes(5)
    answers.forEach((answer) => answer({ data: [] }))
    const settled = await Promise.all([...same, ...others])
    // The three readers got the one answer.
    expect(settled[0]).toBe(settled[1])
    expect(settled[1]).toBe(settled[2])

    // A request that failed is not kept: the next reader asks again.
    list.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('Service Unavailable'), { response: { status: 503 } })))
    await expect(store.getCollection({ type: 'node--page', query: 'page[limit]=7' })).rejects.toThrow('Service Unavailable')
    list.mockImplementation(async () => ({ data: [] }) as never)
    await store.getCollection({ type: 'node--page', query: 'page[limit]=7' })
    expect(list).toHaveBeenCalledTimes(7)
  })

  // 0.25.0 (#789): a flush removes what it names, and nothing else.
  it('flushes a type in one language across every stored query, and leaves the other language', () => {
    const { store } = storeOver({})
    const add = (hash: string, prefix: string | undefined, id: string) => store.addCollection({ collection: { data: [row(id)] } as never, type: 'node--page', hash, prefix })
    add('a', 'en', 'p1')
    add('b', 'en', 'p2')
    add('a', 'es', 'p1')
    store.flushCollection({ type: 'node--page', prefix: 'en' })
    expect(store.collections['node--page']!.a).toHaveProperty('es')
    expect(store.collections['node--page']!.a).not.toHaveProperty('en')
    expect(store.collections['node--page']!.b || {}).not.toHaveProperty('en')

    store.flushResource({ type: 'node--page', prefix: 'en' })
    expect(store.peekResource({ type: 'node--page', id: 'p1', prefix: 'en' })).toBeUndefined()
    expect(store.peekResource({ type: 'node--page', id: 'p2', prefix: 'en' })).toBeUndefined()
    expect(store.peekResource({ type: 'node--page', id: 'p1', prefix: 'es' })?.id).toBe('p1')
  })

  it('takes an empty prefix as a prefix of its own, and something never stored as nothing to flush', () => {
    const { store } = storeOver({})
    store.addResource({ resource: { data: row('p1') as never }, prefix: '' })
    store.addResource({ resource: { data: row('p1') as never } })
    store.flushResource({ type: 'node--page', id: 'p1', prefix: '' })
    expect(store.peekResource({ type: 'node--page', id: 'p1', prefix: '' })).toBeUndefined()
    expect(store.peekResource({ type: 'node--page', id: 'p1' })?.id).toBe('p1')

    expect(() => store.flushCollection({ type: 'node--page', hash: 'never' })).not.toThrow()
    expect(() => store.flushCollection({ type: 'never--stored', query: '' })).not.toThrow()
    expect(() => store.flushResource({ type: 'node--page', id: 'never' })).not.toThrow()
    expect(() => store.flushResource({ type: 'never--stored', prefix: 'en' })).not.toThrow()
    expect(store.peekResource({ type: 'node--page', id: 'p1' })?.id).toBe('p1')
  })

  it('asks for every requested field on a bypass, not only the fields the store lacks', async () => {
    const { store, sent } = storeOver({ 'GET /jsonapi/node/page/p1': individual(page as never) })
    await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title' } } })
    await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title,uid' } }, bypassCache: true })
    expect(sent()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=title', 'GET /jsonapi/node/page/p1?fields[node--page]=title,uid'])
  })

  // 0.25.0 (#789): a collection read again from the store has its included resources whole.
  it('answers a collection again from the store, with its included resources', async () => {
    const { store, sent } = storeOver({
      'GET /jsonapi/node/page?include=uid': { data: [page], included: [user], links: { self: { href: `${BASE_URL}/jsonapi/node/page?include=uid` } } },
    })
    const first = await store.getCollection({ type: 'node--page', query: 'include=uid' })
    expect(first.included).toEqual([user])
    const hit = await store.getCollection({ type: 'node--page', query: 'include=uid' })
    expect(sent()).toHaveLength(1)
    expect(hit.data.map((item) => item.id)).toEqual(['p1'])
    expect(hit.included).toEqual([user])
    // A flushed include is not in the store, so the collection is read again.
    store.flushResource({ type: 'user--user', id: 'u1' })
    const again = await store.getCollection({ type: 'node--page', query: 'include=uid' })
    expect(sent()).toHaveLength(2)
    expect(again.included).toEqual([user])
  })

  // 0.25.2 (#1037): what a read reports when its request fails.
  it('returns the stored resource beside the error when a bypass fails', async () => {
    let down = false
    const { store } = storeOver({ 'GET /jsonapi/node/page/p1': () => (down ? json({ errors: [{ status: '503', title: 'Service Unavailable' }] }, 503) : json({ data: page })) })
    await store.getResource({ type: 'node--page', id: 'p1' })
    down = true
    const refreshed = await store.getResource({ type: 'node--page', id: 'p1', bypassCache: true })
    expect(refreshed.error?.statusCode).toBe(503)
    expect(refreshed.data?.attributes?.title).toBe('About')
    expect(store.peekResource({ type: 'node--page', id: 'p1' })?.attributes?.title).toBe('About')
  })

  it('leaves no empty entry among the includes when Drupal refuses one of them', async () => {
    const { store } = storeOver({
      'GET /jsonapi/node/page/p1': individual(page as never),
      'GET /jsonapi/user/user/u1': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403),
    })
    await store.getResource({ type: 'node--page', id: 'p1' })
    const result = await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(result.data?.id).toBe('p1')
    expect((result.included || []).every((item) => !!item)).toBe(true)
  })

  it('reports a request that never reached Drupal as a 500 with no status text of Drupal\'s', async () => {
    const { store } = storeOver({}, (async () => { throw new TypeError('fetch failed') }) as never)
    const result = await store.getResource({ type: 'node--page', id: 'p1' })
    expect(result.error).toMatchObject({ statusCode: 500, network: true })
    expect(result.data).toBeUndefined()
  })

  it('keeps the requests in flight of each store to that store, and out of its state', async () => {
    const first = storeOver({})
    const list = vi.spyOn(first.client, 'getCollection').mockImplementation(() => new Promise(() => {}) as never)
    void first.store.getCollection({ type: 'node--page' })
    // Another store, on a Pinia and a client of its own, as another request to the server has.
    const second = storeOver({})
    const otherList = vi.spyOn(second.client, 'getCollection').mockImplementation(() => new Promise(() => {}) as never)
    void second.store.getCollection({ type: 'node--page' })
    await tick()
    expect(list).toHaveBeenCalledTimes(1)
    expect(otherList).toHaveBeenCalledTimes(1)
    expect(Object.keys(first.store.$state)).toEqual(['collections', 'resources'])
  })

  it('keeps no included resource of an earlier answer when the same query is stored again without any', async () => {
    const { store, sent } = storeOver({})
    const add = (included?: unknown[]) => store.addCollection({ collection: { data: [row('p1')], ...(included ? { included } : {}) } as never, type: 'node--page', hash: '_default' })
    add([user])
    expect(store.collections['node--page']!._default!.undefined!.included).toEqual([{ type: 'user--user', id: 'u1' }])
    // The key leaves the include out, so an answer to a query with none is stored in the same place.
    add()
    expect(store.collections['node--page']!._default!.undefined!.included).toBeUndefined()
    const held = await store.getCollection({ type: 'node--page' })
    expect(sent()).toEqual([])
    expect(held.data.map((item) => item.id)).toEqual(['p1'])
    expect('included' in held).toBe(false)
  })

  it('takes an empty query as the default collection alone, and an empty prefix as a prefix of its own, at a collection flush', () => {
    const { store } = storeOver({})
    const add = (hash: string, prefix: string) => store.addCollection({ collection: { data: [row('p1')] } as never, type: 'node--page', hash, prefix })
    add('_default', 'en')
    add('a', 'en')
    store.flushCollection({ type: 'node--page', query: '', prefix: 'en' })
    expect(store.collections['node--page']!._default).not.toHaveProperty('en')
    expect(store.collections['node--page']!.a).toHaveProperty('en')

    add('a', '')
    store.flushCollection({ type: 'node--page', hash: 'a', prefix: '' })
    expect(Object.keys(store.collections['node--page']!.a!)).toEqual(['en'])
  })

  it('reads a collection again once it is flushed by its query and prefix', async () => {
    const { store, sent } = storeOver({ 'GET /es/jsonapi/node/page': () => json({ data: [row('p1')] }) })
    const read = { type: 'node--page', query: 'filter[status]=1', prefix: 'es' }
    await store.getCollection(read)
    await store.getCollection(read)
    expect(sent()).toEqual(['GET /es/jsonapi/node/page?filter[status]=1'])
    store.flushCollection(read)
    await store.getCollection(read)
    expect(sent()).toEqual(['GET /es/jsonapi/node/page?filter[status]=1', 'GET /es/jsonapi/node/page?filter[status]=1'])
  })
})

// A resource type, an id, a prefix and a field are a site's data. Any of them can be named after a member every
// object inherits, such as `constructor`.
describe.each(INHERITED_KEYS)('useDruxtStore() with the name %s', (name) => {
  // The state cannot keep a value under two of the names. Such a resource is used and not stored.
  const kept = !UNKEPT_KEYS.includes(name)
  let changed: () => string[]
  beforeEach(() => { changed = watchBuiltIns() })
  // What a failed test changed on a built-in is put back, so the next test starts clean.
  afterEach(() => { changed() })

  // A store of its own Pinia, as each request to a server has, on a Drupal that answers any resource and collection.
  const requestStore = () => {
    const answers = (call: Call): Response => {
      const [, type = '', id] = new URL(call.url).pathname.split('/').slice(1)
      const resource = { type, id: id || 'r1', attributes: { title: `Read ${calls.length}` } }
      return json(id ? { data: resource } : { data: [resource] })
    }
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--page']), [`GET /jsonapi/${name}`]: answers, [`GET /jsonapi/${name}/r1`]: answers, 'GET /jsonapi/node/page': answers, [`GET /jsonapi/node/page/${name}`]: answers, [`GET /es/jsonapi/${name}/r1`]: answers })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { store: useDruxtStore(), resources: () => requested(calls).filter((r) => !r.endsWith('/jsonapi')).map(decodeURIComponent) }
  }

  // Each place a name can take: the resource's type, its id, and the prefix it is read under.
  const places = [
    { place: 'type', type: name, id: 'r1', prefix: undefined },
    { place: 'id', type: 'node--page', id: name, prefix: undefined },
    { place: 'prefix', type: 'node--page', id: 'p1', prefix: name },
  ]

  it.each(places)('keeps a resource with that $place in its own state, and nowhere else', ({ type, id, prefix }) => {
    const { store } = requestStore()
    store.addResource({ prefix, resource: { data: { type, id, attributes: { title: 'First' } } } })
    expect(changed()).toEqual([])
    for (const map of [store.resources, ...Object.values(store.resources), ...Object.values(store.resources).flatMap((byId) => Object.values(byId))]) {
      expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
    }
    expect(store.peekResource({ type, id, prefix })).toEqual(kept ? { type, id, attributes: { title: 'First' } } : undefined)
    expect(store.peekResources({ type, prefix }).map((resource) => resource.id)).toEqual(kept ? [id] : [])

    // Another request's store has none of it.
    const other = requestStore().store
    expect(other.peekResource({ type, id, prefix })).toBeUndefined()
    expect(other.peekMeta({ type, id, prefix })).toBeUndefined()
    expect(other.peekResources({ type, prefix })).toEqual([])
    expect(other.resources).toEqual({})
  })

  it.each(places)('keeps a collection with that $place in its own state, and nowhere else', ({ type, id: hash, prefix }) => {
    const { store } = requestStore()
    store.addCollection({ type, hash, prefix, collection: { data: [{ type: 'node--page', id: 'p1', attributes: { title: 'First' } }] } as never })
    expect(changed()).toEqual([])
    for (const map of [store.collections, ...Object.values(store.collections), ...Object.values(store.collections).flatMap((byHash) => Object.values(byHash))]) {
      expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
    }
    expect(Object.keys(store.collections)).toEqual(kept ? [type] : [])
    expect(requestStore().store.collections).toEqual({})
  })

  it('reads a resource and a collection of that type from Drupal once, and again for another request', async () => {
    const first = requestStore()
    expect((await first.store.getResource({ type: name, id: 'r1' })).data?.attributes).toEqual({ title: 'Read 2' })
    expect((await first.store.getResource({ type: name, id: 'r1' })).data?.attributes).toEqual({ title: kept ? 'Read 2' : 'Read 3' })
    expect((await first.store.getCollection({ type: name })).data.map((row) => row.id)).toEqual(['r1'])
    await first.store.getCollection({ type: name })
    expect(first.resources()).toEqual(kept ? [`GET /jsonapi/${name}/r1`, `GET /jsonapi/${name}`] : [`GET /jsonapi/${name}/r1`, `GET /jsonapi/${name}/r1`, `GET /jsonapi/${name}`, `GET /jsonapi/${name}`])
    expect(changed()).toEqual([])

    // Another request's store reads Drupal itself, and holds none of the first one's answers.
    const second = requestStore()
    expect((await second.store.getResource({ type: name, id: 'r1' })).data?.attributes).toEqual({ title: 'Read 2' })
    expect((await second.store.getCollection({ type: name })).data.map((row) => row.attributes?.title)).toEqual(['Read 3'])
    expect(second.resources()).toEqual([`GET /jsonapi/${name}/r1`, `GET /jsonapi/${name}`])
    expect(changed()).toEqual([])
  })

  it('reads a resource of that id, and under that prefix, from Drupal for each request', async () => {
    const first = requestStore()
    await first.store.getResource({ type: 'node--page', id: name })
    await first.store.getResource({ type: name, id: 'r1', prefix: 'es' })
    const second = requestStore()
    expect((await second.store.getResource({ type: 'node--page', id: name })).data?.attributes).toEqual({ title: 'Read 2' })
    expect(second.resources()).toEqual([`GET /jsonapi/node/page/${name}`])
    expect(changed()).toEqual([])
  })

  it('flushes nothing but its own state for that type, id, hash or prefix', () => {
    const { store } = requestStore()
    store.addResource({ resource: { data: { type: 'node--page', id: 'p1', attributes: { title: 'Kept' } } } })
    for (const other of [...INHERITED_KEYS, 'keys', 'call', 'length']) {
      store.flushResource({ type: name, id: other })
      store.flushResource({ type: name, id: other, prefix: 'toString' })
      store.flushResource({ type: other, id: name, prefix: 'toString' })
      store.flushResource({ type: 'constructor', id: other, prefix: name })
      store.flushCollection({ type: name, hash: other })
      store.flushCollection({ type: name, hash: other, prefix: 'toString' })
      store.flushCollection({ type: 'constructor', hash: other, prefix: name })
    }
    store.flushResource({ type: name })
    store.flushCollection({ type: name })
    expect(changed()).toEqual([])
    expect(store.peekResource({ type: 'node--page', id: 'p1' })).toMatchObject({ attributes: { title: 'Kept' } })
  })

  it('reads a field of that name which a stored copy lacks in one request, with its include', async () => {
    const author = { type: 'user--user', id: 'u1', attributes: { name: 'editor' } }
    // `Object.fromEntries()` makes the field the resource's own, `__proto__` too, as `JSON.parse()` does.
    const page = { type: 'node--page', id: 'p1', attributes: Object.fromEntries([['title', 'About'], [name, 'Held']]), relationships: { uid: { data: { type: 'user--user', id: 'u1' } } } }
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--page', 'user--user']), 'GET /jsonapi/node/page/p1': individual(page as never, [author]), 'GET /jsonapi/user/user/u1': individual(author) })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    const resources = () => requested(calls).filter((r) => !r.endsWith('/jsonapi')).map(decodeURIComponent)

    await store.getResource({ type: 'node--page', id: 'p1', query: { fields: { 'node--page': 'title,uid' } } })
    // The stored copy lacks the field, so it does not answer the read. One request brings the field and the author.
    await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid', fields: { 'node--page': `title,uid,${name}` } } })
    expect(resources()).toEqual(['GET /jsonapi/node/page/p1?fields[node--page]=title,uid', `GET /jsonapi/node/page/p1?include=uid&fields[node--page]=${name}`])
    expect(changed()).toEqual([])
  })

  it('sends a related resource of that type no fieldset the query does not have', async () => {
    const parent = { type: 'node--page', id: 'p1', attributes: { title: 'About' }, relationships: { related: { data: { type: name, id: 'r1' } } } }
    const { fetch, calls } = drupal({ 'GET /jsonapi': index('', ['node--page']), 'GET /jsonapi/node/page/p1': individual(parent as never), [`GET /jsonapi/${name}/r1`]: () => json({ data: { type: name, id: 'r1', attributes: { title: 'Related' } } }) })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    const store = useDruxtStore()
    await store.getResource({ type: 'node--page', id: 'p1' })
    // The parent is stored whole, so its include is read from the store, one related resource at a time.
    await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'related', fields: { 'user--user': 'name' } } })
    expect(requested(calls).filter((r) => !r.endsWith('/jsonapi')).map(decodeURIComponent)).toEqual(['GET /jsonapi/node/page/p1', `GET /jsonapi/${name}/r1`])
    expect(changed()).toEqual([])
  })
})
