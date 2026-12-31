import { describe, expect, it } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { DruxtClient } from '../../packages/client/src'
import type { DruxtClientQuery } from '../../packages/client/src'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import { BASE_URL, drupal, index, json, requested } from './fake-drupal'

const user = { type: 'user--user', id: 'u1', attributes: { name: 'editor' } }
const whole = {
  type: 'node--page',
  id: 'p1',
  attributes: { title: 'About', body: 'Body' },
  relationships: { uid: { data: { type: 'user--user', id: 'u1' } } },
}
const sparse = { ...whole, attributes: { title: 'About' } }

/** The store over a fake Drupal, whose listing gives only the fields asked for and whose resource gives them all. */
const setup = () => {
  const { fetch, calls } = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    'GET /jsonapi/node/page': ({ url }) => {
      const query = new URL(url).searchParams
      return json({ data: [query.has('fields[node--page]') ? sparse : whole], ...(query.has('include') ? { included: [user] } : {}) })
    },
    'GET /jsonapi/node/page/p1': { data: whole },
  })
  const pinia = createPinia()
  // Core's Pinia plugin gives every store the client as `this.$druxt`.
  pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) as never }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
  return { store: useDruxtStore(), reads: () => requested(calls).filter((call) => call.startsWith('GET /jsonapi/node/page/p1')) }
}

const flat = { 'fields[node--page]': 'title' }

describe('a resource read after a listing with a sparse fieldset', () => {
  const queries: Array<[string, () => DruxtClientQuery]> = [
    ['an instance made with a flat key', () => new DrupalJsonApiParams(flat)],
    ['a flat key given to addCustomParam()', () => new DrupalJsonApiParams().addCustomParam(flat)],
    ['a flat key beside addFields() for another type', () => new DrupalJsonApiParams().addFields('user--user', ['name']).addCustomParam(flat)],
    ['a flat key beside an include of dotted paths', () => new DrupalJsonApiParams().addInclude(['uid', 'uid.roles']).addCustomParam(flat)],
    ['addFields()', () => new DrupalJsonApiParams().addFields('node--page', ['title'])],
    ['an instance made with a nested object', () => new DrupalJsonApiParams({ fields: { 'node--page': 'title' } })],
    ['an instance made with a query string', () => new DrupalJsonApiParams('fields[node--page]=title')],
    ['a query object with a flat key', () => ({ ...flat })],
    ['a query string', () => 'fields[node--page]=title'],
  ]

  it.each(queries)('has every field when the fieldset came from %s', async (_name, query) => {
    const { store, reads } = setup()
    const { data } = await store.getCollection({ type: 'node--page', query: query() })
    expect(data[0]!.attributes).toEqual({ title: 'About' })

    const resource = await store.getResource({ type: 'node--page', id: 'p1' })
    expect(resource.data!.attributes).toEqual({ title: 'About', body: 'Body' })
    expect(reads()).toEqual(['GET /jsonapi/node/page/p1'])
  })

  it('is given from the store when the listing asked for whole resources', async () => {
    const { store, reads } = setup()
    await store.getCollection({ type: 'node--page', query: new DrupalJsonApiParams().addInclude(['uid']) })
    const resource = await store.getResource({ type: 'node--page', id: 'p1' })
    expect(resource.data!.attributes).toEqual({ title: 'About', body: 'Body' })
    expect(reads()).toEqual([])
  })
})
