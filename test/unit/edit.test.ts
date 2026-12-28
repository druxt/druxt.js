// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import {
  anchorOf,
  applySaved,
  createDraft,
  defineDruxtEditDestination,
  discardDraft,
  draftErrors,
  draftField,
  draftKey,
  draftPayload,
  draftResource,
  DRUXT_JSONAPI_DESTINATION,
  editDraft,
  editPermission,
  editResource,
  findDraft,
  isDirty,
  jsonApiDestination,
  keyErrors,
  rebaseDraft,
  setDraftErrors,
  startSave,
  updateDraft,
} from '../../packages/core/src/edit'
import type { DruxtDraft } from '../../packages/core/src/edit'
import { entityAnchors, fieldAnchors } from '../../packages/core/src/anchors'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

const ID = 'b0b0b0b0-0000-4000-8000-000000000010'
const USER = 'b0b0b0b0-0000-4000-8000-000000000001'

// A page as JSON:API returns it: links, meta and included resources beside its fields.
const page = {
  type: 'node--page',
  id: ID,
  links: { self: { href: 'https://drupal.test/jsonapi/node/page/x' } },
  meta: { omitted: {} },
  attributes: { title: 'About', status: true, field_keywords: ['pastry', 'egg'] },
  relationships: {
    uid: { data: { type: 'user--user', id: USER }, links: { self: { href: 'https://drupal.test/secret' } } },
    field_tags: { links: { related: { href: 'https://drupal.test/tags' } } },
  },
  included: [{ type: 'user--user', id: USER, attributes: { name: 'druxt' } }],
}

const draftOf = (): DruxtDraft => createDraft({ type: 'node--page', id: ID, langcode: 'en' }, page, { prefix: 'en' })

describe('@druxt/core/edit', () => {
  it('keys a draft by its type, id and language, and a new entity by its local name', () => {
    expect(draftKey({ type: 'node--page', id: ID, langcode: 'en' })).toBe(`node--page:${ID}:en`)
    expect(draftKey({ type: 'node--page', id: ID })).toBe(`node--page:${ID}:`)
    expect(draftKey({ type: 'node--page', local: '3' })).toBe('node--page:new-3:')
    // An id wins over a local name, so a saved entity's draft is everyone's.
    expect(draftKey({ type: 'node--page', id: ID, local: '3' })).toBe(`node--page:${ID}:`)
  })

  it('holds field values only: no links, no meta, no included resources, and no relationship never loaded', () => {
    const draft = draftOf()
    expect(draft.pristine).toEqual({
      type: 'node--page',
      id: ID,
      attributes: { title: 'About', status: true, field_keywords: ['pastry', 'egg'] },
      relationships: { uid: { data: { type: 'user--user', id: USER } } },
    })
    expect(JSON.stringify(draft)).not.toMatch(/drupal\.test|included|omitted/)
    expect(draft).toMatchObject({ key: `node--page:${ID}:en`, status: 'idle', dirty: [], errors: {}, pending: null, prefix: 'en', revision: 0 })
    // A copy: changing the resource later never changes the draft.
    expect(editResource(page).attributes).not.toBe(page.attributes)
  })

  it('tracks the changed fields, and a field set back to its pristine value is clean again', () => {
    let draft = editDraft(draftOf(), 'title', 'About us', { origin: 'form' })
    expect(draft.dirty).toEqual(['title'])
    expect(isDirty(draft)).toBe(true)
    expect(isDirty(draft, 'title')).toBe(true)
    expect(isDirty(draft, 'status')).toBe(false)
    expect(draft.origin).toBe('form')
    expect(draft.revision).toBe(1)
    draft = editDraft(draft, 'field_tags', { data: [{ type: 'taxonomy_term--tags', id: 't1' }] }, { relationship: true })
    expect(draft.dirty).toEqual(['title', 'field_tags'])
    draft = editDraft(draft, 'title', 'About')
    expect(draft.dirty).toEqual(['field_tags'])
    expect(draft.edits.attributes).toEqual({})
    expect(draftResource(draft).relationships).toEqual({ uid: { data: { type: 'user--user', id: USER } }, field_tags: { data: [{ type: 'taxonomy_term--tags', id: 't1' }] } })
  })

  it('sets a whole resource, as a form does, and leaves the draft as it was when nothing changed', () => {
    const draft = draftOf()
    expect(updateDraft(draft, page)).toBe(draft)
    const next = updateDraft(draft, { attributes: { ...page.attributes, title: 'Edited' }, relationships: page.relationships }, 'form')
    expect(next.dirty).toEqual(['title'])
    expect(next.edits).toEqual({ attributes: { title: 'Edited' }, relationships: {} })
  })

  it('sends the changed fields of a saved entity, an emptied one as null, and nothing a never loaded relationship holds', () => {
    let draft = editDraft(draftOf(), 'title', undefined)
    draft = editDraft(draft, 'field_keywords', ['pastry'])
    draft = editDraft(draft, 'uid', { data: null }, { relationship: true })
    expect(draftPayload(draft)).toEqual({
      type: 'node--page',
      id: ID,
      attributes: { title: null, field_keywords: ['pastry'] },
      relationships: { uid: { data: null } },
    })
    // Only the fields a save may send, such as a form display's.
    expect(draftPayload(draft, ['field_keywords'])).toEqual({ type: 'node--page', id: ID, attributes: { field_keywords: ['pastry'] }, relationships: {} })
    expect(draftPayload({ ...draft, fields: ['uid'] })).toEqual({ type: 'node--page', id: ID, attributes: {}, relationships: { uid: { data: null } } })
  })

  it('keeps an attribute emptied to undefined as null, so a save sends it', () => {
    const draft = updateDraft(draftOf(), { attributes: { ...page.attributes, title: undefined }, relationships: page.relationships })
    expect(draft.edits.attributes).toEqual({ title: null })
    expect(draft.dirty).toEqual(['title'])
    expect(draftPayload(draft).attributes).toEqual({ title: null })
    expect(editDraft(draftOf(), 'title', undefined).edits.attributes).toEqual({ title: null })
  })

  it('sends every field of a new entity', () => {
    const draft = editDraft(createDraft({ type: 'node--page', local: '1' }, { type: 'node--page', attributes: { status: true } }), 'title', 'New')
    expect(draft.key).toBe('node--page:new-1:')
    expect(draftPayload(draft)).toEqual({ type: 'node--page', attributes: { status: true, title: 'New' }, relationships: {} })
  })

  it('keys errors by their pointer, and reads each field\'s, its parts included', () => {
    const errors = [
      { status: '422', detail: 'title: This value should not be null.', source: { pointer: '/data/attributes/title' } },
      { status: '422', detail: 'Bad link.', source: { pointer: '/data/attributes/field_link/uri' } },
      { status: '403', detail: 'Forbidden.' },
      { status: '422', detail: 'Bad user.', source: { pointer: '/data/relationships/uid' } },
    ]
    expect(Object.keys(keyErrors(errors))).toEqual(['/data/attributes/title', '/data/attributes/field_link/uri', '', '/data/relationships/uid'])
    const draft = setDraftErrors(editDraft(draftOf(), 'field_link', { uri: 'x' }), errors)
    expect(draft.status).toBe('failed')
    expect(draftErrors(draft)).toHaveLength(4)
    expect(draftField(draft, 'title')).toMatchObject({ id: 'title', relationship: false, pristine: 'About', value: 'About', dirty: false, errors: [errors[0]] })
    expect(draftField(draft, 'field_link')).toMatchObject({ dirty: true, value: { uri: 'x' }, errors: [errors[1]] })
    expect(draftField(draft, 'uid')).toMatchObject({ relationship: true, errors: [errors[3]] })
    expect(draftField(draft, 'nothing')).toBeUndefined()
  })

  it('takes the saved resource as pristine, clears what was sent and keeps an edit made while it saved', () => {
    const draft = editDraft(draftOf(), 'title', 'Sent')
    const sent = draftPayload(draft)
    // The user typed on while the write ran.
    const during = editDraft(editDraft(draft, 'status', false), 'title', 'Sent')
    const saved = applySaved({ ...during, status: 'saving' }, sent, { ...page, attributes: { ...page.attributes, title: 'Sent' } })
    expect(saved).toMatchObject({ status: 'saved', pending: null, errors: {}, dirty: ['status'] })
    expect(saved.pristine.attributes!.title).toBe('Sent')
    expect(JSON.stringify(saved)).not.toMatch(/drupal\.test/)
  })

  it('gives a saved new entity its id and key, and keeps a staged change\'s edits when the destination answers no resource', () => {
    const draft = editDraft(createDraft({ type: 'node--page', local: '1' }, { type: 'node--page' }), 'title', 'New')
    const saved = applySaved(draft, draftPayload(draft), { type: 'node--page', id: 'new-id', attributes: { title: 'New' } })
    expect(saved).toMatchObject({ key: 'node--page:new-id:', id: 'new-id', dirty: [] })
    const staged = applySaved(draft, draftPayload(draft))
    expect(staged).toMatchObject({ key: draft.key, status: 'staged', dirty: ['title'] })
    // Changed again, it is idle, to be sent again.
    expect(editDraft(staged, 'title', 'Again').status).toBe('idle')
  })

  it('gives a saved new entity\'s draft the language Drupal answered, and leaves the key of any other draft', () => {
    const blank = createDraft({ type: 'node--page', local: '1' }, { type: 'node--page' })
    const answer = (langcode: string) => ({ type: 'node--page', id: 'new-id', attributes: { title: 'New', langcode } })
    expect(applySaved(blank, draftPayload(blank), answer('en'))).toMatchObject({ key: 'node--page:new-id:en', langcode: 'en' })
    // An editor opened it in a language.
    const french = createDraft({ type: 'node--page', local: '1', langcode: 'fr' }, { type: 'node--page' })
    expect(applySaved(french, draftPayload(french), answer('en'))).toMatchObject({ key: 'node--page:new-id:fr', langcode: 'fr' })
    // A saved entity's draft opened with no language keeps the key its editors hold.
    const open = createDraft({ type: 'node--page', id: 'new-id' }, { type: 'node--page', id: 'new-id' })
    expect(applySaved(open, draftPayload(open), answer('en')).key).toBe('node--page:new-id:')
  })

  it('gives the same draft back for a field set to the value it holds, so a staged change stays staged', () => {
    const staged = applySaved(editDraft(draftOf(), 'title', 'Edited'), draftPayload(editDraft(draftOf(), 'title', 'Edited')))
    expect(staged.status).toBe('staged')
    expect(editDraft(staged, 'title', 'Edited', { origin: 'form' })).toBe(staged)
    // A clean field given its own value makes no edit.
    expect(editDraft(staged, 'status', true)).toBe(staged)
    // Nor does a relationship given the reference it holds.
    const author = { data: { type: 'user--user', id: USER } }
    const related = editDraft(staged, 'uid', author, { relationship: true })
    expect(editDraft(related, 'uid', { data: { ...author.data } }, { relationship: true })).toBe(related)
    expect(editDraft(staged, 'title', 'Again')).toMatchObject({ status: 'idle', revision: staged.revision + 1 })
  })

  it('discards the edits and errors, and keeps edits over a newer pristine copy', () => {
    const draft = setDraftErrors(editDraft(draftOf(), 'title', 'Edited'), [{ detail: 'No.' }])
    expect(discardDraft(draft, 'form')).toMatchObject({ dirty: [], errors: {}, status: 'idle', origin: 'form', edits: { attributes: {}, relationships: {} } })
    const rebased = rebaseDraft(editDraft(draftOf(), 'title', 'Edited'), { ...page, attributes: { ...page.attributes, status: false } })
    expect(draftResource(rebased).attributes).toMatchObject({ title: 'Edited', status: false })
    // An edit the newer copy already holds is clean.
    expect(rebaseDraft(editDraft(draftOf(), 'title', 'Edited'), { ...page, attributes: { ...page.attributes, title: 'Edited' } }).dirty).toEqual([])
    const same = draftOf()
    expect(rebaseDraft(same, page)).toBe(same)
  })

  it('keeps a write in flight through a discard, and leaves the draft with no edits when that write ends', () => {
    const draft = editDraft(draftOf(), 'title', 'Sent')
    const sent = draftPayload(draft)
    const discarded = discardDraft(startSave(draft, 'jsonapi', sent), 'form')
    // The edits are gone, and the write still holds the draft.
    expect(discarded).toMatchObject({ dirty: [], errors: {}, status: 'saving', pending: { destination: 'jsonapi', payload: sent }, origin: 'form' })
    const saved = applySaved(discarded, sent, { ...page, attributes: { ...page.attributes, title: 'Sent' } })
    expect(saved).toMatchObject({ status: 'saved', pending: null, dirty: [], pristine: { attributes: { title: 'Sent' } } })
  })

  it('keeps a field changed after a discard and set back to its old value, as an edit over the saved one', () => {
    const draft = editDraft(editDraft(draftOf(), 'title', 'B'), 'uid', { data: null }, { relationship: true })
    const sent = draftPayload(draft)
    const answer = { ...page, attributes: { ...page.attributes, title: 'B' }, relationships: { uid: { data: null } } }
    const discarded = discardDraft(startSave(draft, 'jsonapi', sent), 'form')
    // The editor types on after the discard, and ends on the value from before the save.
    const retyped = editDraft(editDraft(discarded, 'title', 'C'), 'title', 'About')
    expect(retyped).toMatchObject({ dirty: [], status: 'saving' })
    const saved = applySaved(retyped, sent, answer)
    expect(saved).toMatchObject({ pristine: { attributes: { title: 'B' } }, edits: { attributes: { title: 'About' }, relationships: {} }, dirty: ['title'] })
    // A form sets its whole resource. Only the field that held an edit since the discard is kept.
    const form = updateDraft(updateDraft(discarded, { attributes: { ...page.attributes, title: 'C' } }), { attributes: { ...page.attributes } })
    expect(applySaved(form, sent, answer).dirty).toEqual(['title'])
    // A discard alone, and a second discard after the typing, still end clean.
    expect(applySaved(discarded, sent, answer).dirty).toEqual([])
    expect(applySaved(discardDraft(retyped), sent, answer).dirty).toEqual([])
  })

  it('stages a draft only when the destination took what it holds now', () => {
    const draft = editDraft(draftOf(), 'title', 'B')
    const sent = draftPayload(draft)
    const saving = startSave(draft, 'review', sent)
    expect(applySaved(saving, sent)).toMatchObject({ status: 'staged', dirty: ['title'] })
    // The user typed on while the destination took the change, so it never got this value.
    expect(applySaved(editDraft(saving, 'title', 'C'), sent)).toMatchObject({ status: 'idle', pending: null, dirty: ['title'], edits: { attributes: { title: 'C' } } })
    // The same for another field, and for a field set back to what Drupal holds.
    expect(applySaved(editDraft(saving, 'status', false), sent)).toMatchObject({ status: 'idle', dirty: ['title', 'status'] })
    expect(applySaved(editDraft(saving, 'title', 'About'), sent)).toMatchObject({ status: 'idle', dirty: [] })
    // One save sent the title alone. The draft may send the other field too, so it still has that one to send.
    const limited = startSave(editDraft(draft, 'status', false), 'review', sent)
    expect(applySaved(limited, sent, undefined, ['title'])).toMatchObject({ status: 'idle', dirty: ['title', 'status'] })
    // A field the draft itself may never send leaves nothing to send.
    expect(applySaved({ ...limited, fields: ['title'] }, sent, undefined, ['title'])).toMatchObject({ status: 'staged', dirty: ['title', 'status'] })
    // A new entity's save sends its form's fields. A default that nobody changed is nothing left to send.
    const fresh = editDraft(createDraft({ type: 'node--page', local: '1' }, { type: 'node--page', attributes: { title: '', status: true } }), 'title', 'New')
    const created = draftPayload(fresh, ['title'])
    expect(applySaved(startSave(fresh, 'review', created), created, undefined, ['title'])).toMatchObject({ status: 'staged' })
  })

  it('keeps a field set back to its old value while its save ran, as an edit over the saved one', () => {
    const draft = editDraft(editDraft(draftOf(), 'title', 'B'), 'uid', { data: null }, { relationship: true })
    const sent = draftPayload(draft)
    const saving = startSave(draft, 'jsonapi', sent)
    const answer = { ...page, attributes: { ...page.attributes, title: 'B' }, relationships: { uid: { data: null } } }
    // With no change meanwhile, the draft is clean.
    expect(applySaved(saving, sent, answer)).toMatchObject({ status: 'saved', dirty: [] })
    // The title and the author went back to what they were, which Drupal no longer holds.
    const reverted = editDraft(editDraft(saving, 'title', 'About'), 'uid', { data: { type: 'user--user', id: USER } }, { relationship: true })
    expect(reverted.dirty).toEqual([])
    const saved = applySaved(reverted, sent, answer)
    expect(saved).toMatchObject({ status: 'saved', pristine: { attributes: { title: 'B' } }, edits: { attributes: { title: 'About' }, relationships: { uid: { data: { type: 'user--user', id: USER } } } } })
    expect(saved.dirty.sort()).toEqual(['title', 'uid'])
    // A new entity sends every field. One that was never edited stays clean.
    const fresh = editDraft(createDraft({ type: 'node--page', local: '1' }, { type: 'node--page', attributes: { title: '', status: true } }), 'title', 'New')
    const created = applySaved(editDraft(startSave(fresh, 'jsonapi', draftPayload(fresh)), 'title', ''), draftPayload(fresh), { type: 'node--page', id: 'new-id', attributes: { title: 'New', status: true } })
    expect(created).toMatchObject({ id: 'new-id', dirty: ['title'], edits: { attributes: { title: '' } } })
  })

  it('finds a draft by the anchors on the page, with the field and the item they name', () => {
    const drafts = { [draftOf().key]: editDraft(draftOf(), 'field_keywords', ['pie', 'egg']) }
    expect(findDraft(drafts, {})).toBeUndefined()
    expect(findDraft(drafts, { entity: 'other' })).toBeUndefined()
    expect(findDraft(drafts, { entity: ID, type: 'node--article' })).toBeUndefined()
    expect(findDraft(drafts, { entity: ID, langcode: 'es' })).toBeUndefined()
    expect(findDraft(drafts, { entity: ID })?.draft.key).toBe(`node--page:${ID}:en`)
    const match = findDraft(drafts, { entity: ID, type: 'node--page', langcode: 'en', field: 'field_keywords', delta: 0 })
    expect(match?.field).toMatchObject({ pristine: ['pastry', 'egg'], value: ['pie', 'egg'], dirty: true })
    expect(match?.item).toBe('pie')
    // A single value is its own item 0.
    expect(findDraft(drafts, { entity: ID, field: 'uid', delta: 0 })?.item).toEqual({ type: 'user--user', id: USER })
    expect(findDraft(drafts, { entity: ID, field: 'uid', delta: 1 })?.item).toBeUndefined()
  })

  it('finds the draft in an anchor\'s language before one opened with no language', () => {
    // The entity was opened twice: once with no language, and once in Spanish. The draft with none is the older one.
    const bare = createDraft({ type: 'node--page', id: ID }, page)
    const es = editDraft(createDraft({ type: 'node--page', id: ID, langcode: 'es' }, page, { prefix: 'es' }), 'title', 'Acerca')
    const drafts = { [bare.key]: bare, [es.key]: es }
    const match = findDraft(drafts, { entity: ID, langcode: 'es', field: 'title' })
    expect(match?.draft.key).toBe(`node--page:${ID}:es`)
    expect(match?.field).toMatchObject({ value: 'Acerca', dirty: true })
    // A language no draft was opened in still finds the draft with none, and so does an anchor with none.
    expect(findDraft(drafts, { entity: ID, langcode: 'fr' })?.draft.key).toBe(bare.key)
    expect(findDraft(drafts, { entity: ID })?.draft.key).toBe(bare.key)
  })

  it('reads the anchors around an element, so a click inside a field names its draft', () => {
    const root = document.createElement('article')
    Object.entries(entityAnchors('node--page', ID, 'en')).forEach(([name, value]) => root.setAttribute(name, value))
    root.innerHTML = '<div><ul data-druxt-field="field_keywords"><li data-druxt-field="field_keywords" data-druxt-delta="1"><b>egg</b></li></ul></div>'
    expect(anchorOf(root.querySelector('b'))).toEqual({ entity: ID, type: 'node--page', langcode: 'en', field: 'field_keywords', delta: 1 })
    expect(anchorOf(root)).toEqual({ entity: ID, type: 'node--page', langcode: 'en' })
    expect(Object.keys(fieldAnchors('x'))).toEqual(['data-druxt-field'])
    expect(anchorOf(null)).toEqual({})
  })

  it('defines a destination, refusing one with no name or no save', () => {
    expect(() => defineDruxtEditDestination({ name: '', save: async () => {} })).toThrow(TypeError)
    expect(() => defineDruxtEditDestination({ name: 'x' } as never)).toThrow(TypeError)
    const destination = defineDruxtEditDestination({ name: 'review', save: async () => {} })
    expect(Object.isFrozen(destination)).toBe(true)
    expect(jsonApiDestination.name).toBe(DRUXT_JSONAPI_DESTINATION)
  })

  it('writes through the JSON:API destination with the client it is given, and holds no token afterwards', async () => {
    const token = 'secret-token-value'
    const client = {
      auth: { token },
      createResource: vi.fn(async (resource: { attributes: object }) => ({ data: { data: { ...page, attributes: { ...page.attributes, ...resource.attributes } } } })),
    }
    const draft = editDraft(draftOf(), 'title', 'Saved')
    const payload = draftPayload(draft)
    expect(jsonApiDestination.canSave!(draft, { payload })).toBe(false)
    expect(jsonApiDestination.canSave!(draft, { payload, client })).toBe(true)
    await expect(jsonApiDestination.save(draft, { payload })).rejects.toThrow(TypeError)
    const result = await jsonApiDestination.save(draft, { payload, client, prefix: 'en' })
    expect(client.createResource).toHaveBeenCalledWith(payload, 'en')
    const saved = applySaved(draft, payload, result!.data)
    expect(saved.pristine.attributes!.title).toBe('Saved')
    expect(JSON.stringify(saved)).not.toContain(token)
    // The draft as the store holds it while the write runs.
    const saving = startSave(draft, 'jsonapi', payload, 'form')
    expect(saving).toMatchObject({ status: 'saving', origin: 'form', pending: { destination: 'jsonapi', payload } })
    expect(Object.keys(saving.pending!)).toEqual(['destination', 'payload'])
    expect(JSON.stringify(saving)).not.toContain(token)
  })

  it('reports permission denied without editing or a signed-in user, allowed on an update link, and unknown otherwise', () => {
    expect(editPermission({ enabled: false, signedIn: true })).toBe('denied')
    expect(editPermission({ signedIn: false, links: { update: { href: 'x' } } })).toBe('denied')
    expect(editPermission({ signedIn: true })).toBe('unknown')
    expect(editPermission({ signedIn: true, links: { self: { href: 'x' } } })).toBe('unknown')
    expect(editPermission({ signedIn: true, links: { update: { href: 'x' } } })).toBe('allowed')
    expect(editPermission({ signedIn: true, links: { 'edit-form': { href: 'x' } } })).toBe('allowed')
  })
})

// A Drupal field can have any name, one a plain object inherits a member under too, such as `constructor`.
describe.each(INHERITED_KEYS)('@druxt/core/edit, with a field named %s', (name) => {
  it('has no such field until the entity or an edit has one', () => {
    const draft = draftOf()
    expect(draftField(draft, name)).toBeUndefined()
    const edited = editDraft(draft, name, 'Edited')
    expect(draftField(edited, name)).toEqual({ id: name, relationship: false, pristine: undefined, value: 'Edited', dirty: true, errors: [] })
    expect(edited.dirty).toEqual([name])
    expect(Object.getPrototypeOf(edited.edits.attributes)).toBe(Object.prototype)
  })

  it('reads the field the entity has, as an attribute and as a relationship', () => {
    // `Object.fromEntries()` makes the field the resource's own, `__proto__` too, as `JSON.parse()` does.
    const attribute = createDraft({ type: 'node--page', id: ID }, { ...page, attributes: Object.fromEntries([[name, 'Held']]) })
    expect(draftField(attribute, name)).toMatchObject({ relationship: false, pristine: 'Held', value: 'Held', dirty: false })
    const relationship = createDraft({ type: 'node--page', id: ID }, { ...page, relationships: Object.fromEntries([[name, { data: { type: 'user--user', id: USER } }]]) })
    expect(draftField(relationship, name)).toMatchObject({ relationship: true, pristine: { data: { type: 'user--user', id: USER } }, dirty: false })
  })

  it('leaves the field clean when it is emptied and the entity never had it, as any other field', () => {
    const draft = draftOf()
    expect(editDraft(draft, 'field_other', null)).toBe(draft)
    expect(editDraft(draft, name, null)).toBe(draft)
    expect(editDraft(draft, name, { data: undefined }, { relationship: true })).toBe(draft)
  })

  it('has the field left to send when a save of the other fields is staged', () => {
    const draft = editDraft(editDraft(draftOf(), 'title', 'B'), name, 'Edited')
    const sent = draftPayload(draft, ['title'])
    expect(sent.attributes).toEqual({ title: 'B' })
    expect(applySaved(startSave(draft, 'review', sent), sent, undefined, ['title'])).toMatchObject({ status: 'idle', dirty: ['title', name] })
  })

  it('keeps the field as an edit when it was set back to its old value while its save ran', () => {
    const draft = editDraft(draftOf(), name, 'Edited')
    const sent = draftPayload(draft)
    const reverted = editDraft(startSave(draft, 'jsonapi', sent), name, null)
    expect(reverted.dirty).toEqual([])
    const saved = applySaved(reverted, sent, { ...page, attributes: { ...page.attributes, ...Object.fromEntries([[name, 'Edited']]) } })
    expect(saved.dirty).toEqual([name])
    expect(Object.entries(saved.edits.attributes)).toEqual([[name, null]])
  })

  it('keys an error whose pointer is that name, with the errors of no field when a map keeps nothing under it', () => {
    const errors = [{ status: '422', detail: 'First.', source: { pointer: name } }, { status: '422', detail: 'Second.', source: { pointer: name } }, { status: '403', detail: 'Forbidden.' }]
    const keyed = keyErrors(errors)
    expect(Object.getPrototypeOf(keyed)).toBe(Object.prototype)
    expect(Object.entries(keyed)).toEqual(UNKEPT_KEYS.includes(name) ? [['', errors]] : [[name, errors.slice(0, 2)], ['', errors.slice(2)]])
    expect(draftErrors(setDraftErrors(draftOf(), errors))).toHaveLength(3)
  })
})

const NESTED_PARENT = 'b0b0b0b0-0000-4000-8000-0000000000a1'
const NESTED_CHILD = 'b0b0b0b0-0000-4000-8000-0000000000a2'

// A page whose `field_related` lists two pages. The second is rendered inside item 1, as a list's item holds a
// referenced entity. The child's own `field_keywords` has a root that names the field, and two items.
const nestedPage = (): HTMLElement => {
  const root = document.createElement('article')
  root.setAttribute('data-druxt-entity', NESTED_PARENT)
  root.setAttribute('data-druxt-type', 'node--page')
  root.setAttribute('data-druxt-langcode', 'en')
  root.innerHTML = `<ul>
    <li data-druxt-field="field_related" data-druxt-delta="0">First</li>
    <li data-druxt-field="field_related" data-druxt-delta="1">
      <div id="child" data-druxt-entity="${NESTED_CHILD}" data-druxt-type="node--page" data-druxt-langcode="en">
        <h2 id="heading">Second</h2>
        <div id="keywords" data-druxt-field="field_keywords">
          <label id="label">Keywords</label>
          <span data-druxt-field="field_keywords" data-druxt-delta="0">pastry</span>
          <span id="egg" data-druxt-field="field_keywords" data-druxt-delta="1">egg</span>
        </div>
      </div>
    </li>
  </ul>`
  return root
}

const nestedChild = { type: 'node--page', id: NESTED_CHILD, attributes: { title: 'Second', field_keywords: ['pastry', 'egg'] }, relationships: { field_related: { data: [{ type: 'node--page', id: 'x' }, { type: 'node--page', id: 'y' }] } } }
const nestedDrafts = () => {
  const draft = createDraft({ type: 'node--page', id: NESTED_CHILD }, nestedChild)
  return { [draft.key]: draft }
}

describe('anchorOf() in an entity rendered inside another entity\'s item', () => {
  it('names no item for the child\'s field root, which has no delta of its own', () => {
    const root = nestedPage()
    // The control: an item of the child's own field names its delta.
    expect(anchorOf(root.querySelector('#egg'))).toEqual({ entity: NESTED_CHILD, type: 'node--page', langcode: 'en', field: 'field_keywords', delta: 1 })
    expect(anchorOf(root.querySelector('#label'))).toEqual({ entity: NESTED_CHILD, type: 'node--page', langcode: 'en', field: 'field_keywords' })
  })

  it('finds the child\'s whole field for that root, and not the keyword at the parent\'s delta', () => {
    const match = findDraft(nestedDrafts(), anchorOf(nestedPage().querySelector('#label')))
    expect(match?.field?.id).toBe('field_keywords')
    expect(match && 'item' in match).toBe(false)
  })

  it('names no field of the child for an element of the child outside its fields', () => {
    expect(anchorOf(nestedPage().querySelector('#heading'))).toEqual({ entity: NESTED_CHILD, type: 'node--page', langcode: 'en' })
  })

  // The child has a field of the same name as the one it is rendered in, as a page that relates to pages does.
  it('finds the child\'s draft alone for such an element, and none of its fields', () => {
    const match = findDraft(nestedDrafts(), anchorOf(nestedPage().querySelector('#heading')))
    expect(match?.draft.id).toBe(NESTED_CHILD)
    expect(match?.field).toBeUndefined()
  })
})
