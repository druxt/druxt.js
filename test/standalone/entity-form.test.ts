import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch, setup, url } from '@nuxt/test-utils/e2e'
import { DruxtClient } from '../../packages/client/src'
import type { DruxtError, JsonApiError, JsonApiResource } from '../../packages/client/src'
import type { Schema } from '../../packages/schema/src/runtime/types'
import { matchesField } from '../../packages/entity/src/runtime/fields'
import { applySaved, createDraft, draftPayload, editDraft, jsonApiDestination } from '../../packages/core/src/edit'
import { hasDrush } from './drush'
import { testEditor } from './editor'
import { installPackages } from './installed'

const BASE_URL = process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888'
const CLIENT_ID = 'druxt-test'
// This run's own: the page's title.
const RUN = randomUUID()
const TITLE = `Druxt form test ${RUN}`
const DRAFT_TITLE = `Saved through the draft ${RUN}`

// The backend's editor for this test, and one published page for the form to edit.
const { prepare, tearDown, left } = testEditor({
  client: CLIENT_ID,
  scope: 'druxt_form_test',
  editor: 'druxt-form-editor',
  title: TITLE,
  titles: [`Saved by DruxtEntityForm ${RUN}`, DRAFT_TITLE],
})

describe.skipIf(!hasDrush)('@druxt/entity, a failed set-up of the form test', () => {
  it('leaves neither the editor nor its consumer behind', async () => {
    await expect(prepare(true)).rejects.toThrow()
    expect(left()).toEqual({ users: 0, consumers: 0, scopes: 0 })
  })
})

describe.skipIf(!hasDrush)('@druxt/entity, DruxtEntityForm saving as the signed-in user', async () => {
  // Registered before the set-up, so it runs however the set-up or the tests end.
  afterAll(() => {
    tearDown()
    expect(left()).toEqual({ users: 0, consumers: 0, scopes: 0 })
  })
  installPackages('entity-form', ['client', 'core', 'schema', 'entity'])
  // In a hook, before the app's own, so it runs after the failed set-up above has been undone.
  let created: { uuid: string, token: string }
  let token = ''
  beforeAll(async () => {
    created = await prepare()
    token = created.token
  })

  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/entity-form', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  // The browser's client: the site's own origin, which proxies the JSON:API, with the token a sign-in stored.
  const browser = (signedIn: boolean) => {
    const client = new DruxtClient(url('/').replace(/\/$/, ''), { auth: { clientId: CLIENT_ID } })
    if (signedIn) client.auth!.setTokens({ access_token: token })
    return client
  }
  // What the form sends: the fields its display shows, read from Drupal's form display.
  const display = async (): Promise<Schema> => {
    const { data } = await browser(true).getCollection('entity_form_display--entity_form_display', { 'filter[drupal_internal__id]': 'node.page.default' })
    const content = (data as JsonApiResource[])[0]!.attributes!.content as Record<string, unknown>
    return { fields: Object.keys(content).map((id) => ({ id, type: 'widget' })) } as unknown as Schema
  }
  const load = async () => (await browser(true).getResource('node--page', created.uuid)).data

  it('renders the form for the signed-in editor, with no token in the page or its payload', async () => {
    const html = await $fetch<string>(`/?uuid=${created.uuid}`, { headers: { cookie: `druxt.auth.access_token=${token}` } })
    expect(html).toMatch(/<form class="druxt-entity-form"/)
    expect(html).toContain(`value="${TITLE}"`)
    expect(html).toContain('druxt-form__widget')
    expect(html).not.toContain(token)
    // The form's draft is the browser's: the edit store keeps drafts out of the payload, so none is in the page.
    expect(html).not.toMatch(/pristine|"dirty"/)
  })

  it('writes a draft through the JSON:API destination with the browser\'s token, and the draft holds field values only', async () => {
    const entity = await load()
    const fields = (await display()).fields.map((field) => field.id)
    const draft = editDraft(createDraft({ type: entity.type, id: entity.id, langcode: 'en' }, entity, { fields }), 'title', DRAFT_TITLE)
    const payload = draftPayload(draft)
    // A saved entity's changed field alone.
    expect(payload).toEqual({ type: 'node--page', id: created.uuid, attributes: { title: DRAFT_TITLE }, relationships: {} })

    const refused = await jsonApiDestination.save(draft, { payload, client: browser(false) }).catch((err: DruxtError) => err)
    expect((refused as DruxtError).response?.status).toBe(403)

    const client = browser(true)
    const result = await jsonApiDestination.save(draft, { payload, client })
    const saved = applySaved(draft, payload, result!.data)
    expect(saved).toMatchObject({ status: 'saved', dirty: [] })
    expect(saved.pristine.attributes!.title).toBe(DRAFT_TITLE)
    // Field values only: no token, and none of Drupal's links naming the backend.
    expect(JSON.stringify(saved)).not.toContain(token)
    expect(JSON.stringify(saved)).not.toContain(BASE_URL)
    const stored = await fetch(`${BASE_URL}/jsonapi/node/page/${created.uuid}`, { headers: { authorization: `Bearer ${token}` } })
    expect(((await stored.json()) as { data: JsonApiResource }).data.attributes!.title).toBe(DRAFT_TITLE)
  })

  it('saves the fields its display shows through the site\'s proxy with the browser\'s token, which Drupal needs', async () => {
    const entity = await load()
    // As the form sends it: its draft's changed fields, of those its display shows.
    const fields = (await display()).fields.map((field) => field.id)
    // A JSON:API resource object, as the JSON:API destination hands it to the client.
    const payload = draftPayload(editDraft(createDraft({ type: entity.type, id: entity.id }, entity, { fields }), 'title', `Saved by DruxtEntityForm ${RUN}`)) as Partial<JsonApiResource> & { type: string }
    expect(Object.keys(payload.attributes!)).toContain('title')

    const refused = await browser(false).createResource(payload).catch((err: DruxtError) => err)
    expect((refused as DruxtError).response?.status).toBe(403)

    const saved = await browser(true).createResource(payload)
    expect(saved.status).toBe(200)
    expect(saved.data.data.attributes!.title).toBe(`Saved by DruxtEntityForm ${RUN}`)
    // As Drupal now holds it.
    const stored = await fetch(`${BASE_URL}/jsonapi/node/page/${created.uuid}`, { headers: { authorization: `Bearer ${token}` } })
    expect(((await stored.json()) as { data: JsonApiResource }).data.attributes!.title).toBe(`Saved by DruxtEntityForm ${RUN}`)
  })

  it('reads the field Drupal names in a failed save, as the form matches its errors to its fields', async () => {
    const entity = await load()
    const failed = await browser(true).createResource({ type: entity.type, id: entity.id, attributes: { title: null }, relationships: {} }).catch((err: DruxtError) => err)
    const response = (failed as DruxtError).response
    expect(response?.status).toBe(422)
    const errors = (response?.data as { errors: JsonApiError[] }).errors
    expect(errors.filter((error) => matchesField(error, 'title'))).toHaveLength(errors.length)
    expect(errors[0]!.detail).toMatch(/^title: /)
  })
})
