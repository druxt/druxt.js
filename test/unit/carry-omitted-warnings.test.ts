// Since the SA-CORE-2026-020 releases, Drupal sends `meta.omitted` only when `jsonapi.debug` is on. A production site
// that withholds resources answers with an empty 200 and no word of it. Each place that reads `meta.omitted` is given
// both answers here: nothing crashes on the silent one, and nothing states an empty result as the site's own.
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import type { Schema } from '@druxt/schema/types'
import { DruxtClient, DruxtPermissionsError, omittedResources } from '../../packages/client/src'
import type { DruxtRequestEvent } from '../../packages/client/src'
import { buildCredentialsHint } from '../../packages/core/src/module'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import { buildFields } from '../../packages/entity/src/runtime/fields'
import type { DruxtEntityModel } from '../../packages/entity/src/runtime/types'
import { DRUXT_E08001 } from '../../packages/blocks/src/runtime/errors'
import { readBlockIndex, readPlacements } from '../../packages/blocks/src/runtime/server/placements'
import { DruxtSchema } from '../../packages/schema/src/runtime/generator'
import { noSchemasMessage } from '../../packages/schema/src/utils/no-schemas'
import { BASE_URL, display, displays, drupal, index, json, requested } from './fake-drupal'

const DETAIL = 'Some resources have been omitted because of insufficient authorization.'
const q = (params: Record<string, string>) => new URLSearchParams(params).toString()

/** An empty collection as a production Drupal sends it: no data, and no word of what it withheld. */
const silent = () => ({ data: [] })
/** The same collection with `jsonapi.debug` on: Drupal names what it withheld, and the permission it wants. */
const told = (type: string, permission: string) => ({
  data: [],
  meta: { omitted: { detail: DETAIL, links: {
    help: { href: 'https://www.drupal.org/docs/8/modules/json-api/filtering' },
    'item--a': { href: `${BASE_URL}/jsonapi/${type.replace('--', '/')}/a1`, meta: { rel: 'item', detail: `The '${permission}' permission is required.` } },
  } } },
})

describe('DruxtClient, when Drupal withholds resources', () => {
  it('checkPermissions() throws the permissions with meta.omitted, and nothing without it', () => {
    const client = new DruxtClient(BASE_URL, { fetch: drupal({}).fetch })
    expect(() => client.checkPermissions({ data: silent() as never })).not.toThrow()
    const error = (() => {
      try {
        client.checkPermissions({ data: told('user--user', 'access user profiles') as never })
      } catch (err) {
        return err
      }
    })()
    expect(error).toBeInstanceOf(DruxtPermissionsError)
    expect((error as DruxtPermissionsError).permissions).toEqual(['access user profiles'])
  })

  it('omittedResources() gives the withheld resources with meta.omitted, and undefined without it', () => {
    expect(omittedResources(silent())).toBeUndefined()
    expect(omittedResources({ data: [], meta: { count: 0 } })).toBeUndefined()
    expect(omittedResources(told('user--user', 'access user profiles'))).toEqual({ detail: DETAIL, resources: [{ type: 'user--user', id: 'a1' }] })
  })

  it('warns DRUXT_E01001 and marks the request with meta.omitted, and reads the silent answer as an empty list with no warning', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['user--user', 'node--page']),
      'GET /jsonapi/user/user': told('user--user', 'access user profiles'),
      'GET /jsonapi/node/page': silent(),
    })
    const warn = vi.fn()
    const client = new DruxtClient(BASE_URL, { fetch, logger: { info: () => {}, warn }, warnOmitted: true })
    const ends: DruxtRequestEvent[] = []
    client.onRequest((event) => { if (event.type === 'end') ends.push(event) })

    expect((await client.getCollection('node--page')).data).toEqual([])
    expect(warn).not.toHaveBeenCalled()
    expect(ends.at(-1)).not.toHaveProperty('omitted')

    expect((await client.getCollection('user--user')).data).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('DRUXT_E01001')
    expect(ends.at(-1)).toMatchObject({ omitted: DETAIL })
  })
})

describe('the schema build, when Drupal withholds every display', () => {
  const site = (answer: object) => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display']),
      'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id': answer,
      'GET /jsonapi/entity_form_display/entity_form_display?sort=drupal_internal__id': answer,
    })
    return new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
  }

  it('fails on Drupal\'s permissions with meta.omitted', async () => {
    const error = await site(told('entity_view_display--entity_view_display', 'administer display modes')).get().then(() => undefined, (err: Error) => err)
    expect(error?.message).toContain('Required permissions')
    expect(error?.message).toContain('administer display modes')
    expect(buildCredentialsHint({}, error)).toContain('DRUXT_BUILD_SCOPE')
  })

  it('generates nothing, and throws nothing, on the silent answer', async () => {
    expect((await site(silent()).get()).schemas).toEqual({})
  })

  // The schema module turns no schemas into this error. The hint is the build's own, for each state of its credentials.
  it.each([
    ['no credentials', {}],
    ['credentials and no scope', { clientId: 'build', clientSecret: 'secret' }],
    ['credentials and a scope', { clientId: 'build', clientSecret: 'secret', scope: 'druxt_build' }],
  ])('names access as a cause of no schemas, and how to see what Drupal withheld, with %s', (_name, auth) => {
    const message = noSchemasMessage(buildCredentialsHint(auth))
    expect(message).toContain('Drupal may be withholding its displays from the build')
    expect(message).toContain('jsonapi.debug')
    // It never states that the site has nothing to render.
    expect(message).not.toMatch(/has no content types\b(?! yet)|no entity displays? exists?/i)
    expect(message).toContain('may have no content types yet')
    expect(message).not.toContain('—')
  })

  // The hint's "the permissions Drupal names" points at Drupal's omitted list, which a production site does not send.
  it('says how to make Drupal name its permissions wherever the error tells the reader to grant the ones Drupal names', () => {
    for (const auth of [{}, { clientId: 'build', clientSecret: 'secret' }]) {
      const hint = buildCredentialsHint(auth)
      expect(hint).toContain('the permissions Drupal names')
      const message = noSchemasMessage(hint)
      expect(message.indexOf('jsonapi.debug')).toBeGreaterThan(-1)
    }
  })
})

describe('a schema\'s base field overrides, when Drupal withholds them', () => {
  const view = {
    ...display('node', 'article', 'default', true),
    attributes: { ...display('node', 'article', 'default', true).attributes, content: { title: { type: 'string', label: 'above', weight: 0, settings: {} } } },
  }
  const build = async (bundle: string, overrides: object) => {
    const article = { ...view, id: `node-${bundle}-default`, attributes: { ...view.attributes, bundle, drupal_internal__id: `node.${bundle}.default` } }
    const { fetch } = drupal({
      'GET /jsonapi': index('', [`node--${bundle}`, 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'base_field_override--base_field_override']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', [article]),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': `node.${bundle}.default` })]: displays('view', [article]),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': bundle })]: { data: [] },
      ['GET /jsonapi/base_field_override/base_field_override?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': bundle })]: overrides,
    })
    const warn = vi.fn()
    const client = new DruxtClient(BASE_URL, { fetch, cache: {} })
    client.log = { ...client.log, warn } as never
    const { schemas } = await new DruxtSchema(BASE_URL, { druxtClient: client }).get()
    const warnings = warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith('DRUXT_E02002'))
    return { schema: schemas[`node--${bundle}--default--view`] as Schema, warnings }
  }

  it('warns DRUXT_E02002 with meta.omitted', async () => {
    const { schema, warnings } = await build('article', { data: [], meta: { omitted: { detail: DETAIL, links: {} } } })
    expect(schema.fields[0]!.label.text).toBeNull()
    expect(warnings).toHaveLength(1)
  })

  // An empty list is also what a bundle with no override of its own answers, so the silent answer says nothing.
  it('builds the schema with Drupal\'s default labels, and no warning, on the silent answer', async () => {
    const { schema, warnings } = await build('page', silent())
    expect(schema.fields.map((field) => field.id)).toEqual(['title'])
    expect(schema.fields[0]!.label.text).toBeNull()
    expect(warnings).toEqual([])
  })
})

describe('the block placements, when Drupal withholds them', () => {
  const client = (answer: object) => {
    const fake = drupal({ 'GET /jsonapi': index('', ['block--block']), 'GET /en/jsonapi': index('/en', ['block--block']), 'GET /jsonapi/block/block': () => json(answer), 'GET /en/jsonapi/block/block': () => json(answer) })
    return new DruxtClient(BASE_URL, { fetch: fake.fetch })
  }

  it('refuses with DRUXT_E08001, naming Drupal\'s permission, with meta.omitted', async () => {
    const answer = told('block--block', 'administer blocks')
    for (const read of [() => readBlockIndex(client(answer)), () => readPlacements(client(answer), 'umami', 'en')]) {
      const error = await read().then(() => undefined, (err: Error) => err)
      expect(error?.message).toContain(DRUXT_E08001)
      expect(error?.message).toContain('the permissions Drupal names: \'administer blocks\'')
    }
  })

  // The read cannot tell the silent answer from a site with no placements, so it gives none and throws nothing.
  it('reads no placements, and throws nothing, on the silent answer', async () => {
    expect(await readBlockIndex(client(silent()))).toEqual({ themes: [], blocks: {} })
    expect(await readPlacements(client(silent()), 'umami', 'en')).toEqual([])
  })
})

describe('the store and an entity\'s fields, when Drupal withholds a referenced entity', () => {
  const page = { type: 'node--page', id: 'p1', attributes: { title: 'About' }, relationships: { uid: { data: { type: 'user--user', id: 'u1' } } } }

  /** A store on a Drupal that denies the page's author, and names the author in `meta.omitted` only when told to. */
  const storeFor = (debug: boolean) => {
    const meta = { omitted: { detail: DETAIL, links: { 'item--a': { href: `${BASE_URL}/jsonapi/user/user/u1` } } } }
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--page', 'user--user']),
      'GET /jsonapi/node/page/p1': () => json({ data: page, ...(debug ? { meta } : {}) }),
      'GET /jsonapi/user/user/u1': () => json({ errors: [{ status: '403', title: 'Forbidden', detail: 'The current user is not allowed to GET the selected resource.' }] }, 403),
    })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { store: useDruxtStore(), users: () => requested(calls).filter((call) => call.includes('/user/user/')) }
  }

  it('keeps the omitted list with meta.omitted, and asks for no denied include again', async () => {
    const { store, users } = storeFor(true)
    const first = await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(first.data?.attributes?.title).toBe('About')
    expect(store.peekMeta({ type: 'node--page', id: 'p1' })).toEqual({ omitted: { detail: DETAIL, resources: [{ type: 'user--user', id: 'u1' }] } })
    await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(users()).toEqual([])
  })

  it('reads the entity, with no omitted list and no include, on the silent answer', async () => {
    const { store } = storeFor(false)
    const first = await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(first.data?.attributes?.title).toBe('About')
    expect(first.included ?? []).toEqual([])
    expect(store.peekMeta({ type: 'node--page', id: 'p1' })?.omitted).toBeUndefined()
  })

  it('answers a second read of the entity from the store on the silent answer, without failing on the denied include', async () => {
    const { store } = storeFor(false)
    await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    const again = await store.getResource({ type: 'node--page', id: 'p1', query: { include: 'uid' } })
    expect(again.data?.attributes?.title).toBe('About')
    expect(again.included ?? []).toEqual([])
  })

  it('buildFields() drops a denied target with the omitted list, and keeps it for its own entity to read without one', () => {
    const schema = { id: 'node--page--default--view', resourceType: 'node--page', groups: [], config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view' }, fields: [
      { id: 'uid', type: 'entity_reference_label', label: { text: 'Author', position: 'above' }, settings: { config: {}, display: {}, storage: { target_type: 'user' } } },
    ] } as unknown as Schema
    const model = { ...page } as DruxtEntityModel
    expect(buildFields({ model, schema, schemaType: 'view', omitted: [{ type: 'user--user', id: 'u1' }] })).toEqual({})
    expect(buildFields({ model, schema, schemaType: 'view' })!.uid!.value).toEqual({ data: { type: 'user--user', id: 'u1' } })
  })
})
