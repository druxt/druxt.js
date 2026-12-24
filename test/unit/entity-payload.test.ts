import { describe, expect, it } from 'vitest'
import { createDraft, draftPayload, updateDraft } from '../../packages/core/src/edit'

// What DruxtEntityForm sends: its draft's payload, limited to the fields its form display shows, `title` and `uid` here,
// as the display's `links` component has no field.
const FIELDS = ['title', 'uid']

const model = {
  type: 'node--page',
  id: 'b0b0b0b0-0000-4000-8000-000000000010',
  links: { self: { href: 'https://drupal.test/jsonapi/node/page/1' } },
  meta: {},
  attributes: { title: 'About', drupal_internal__nid: 1, links: 'x' },
  relationships: {
    uid: { data: { type: 'user--user', id: 'b0b0b0b0-0000-4000-8000-000000000011' }, links: { self: { href: 'https://drupal.test/x' } } },
    revision_uid: { data: null },
  },
  included: [{ type: 'user--user', id: 'b0b0b0b0-0000-4000-8000-000000000011', attributes: {} }],
}
const { id: _id, ...unsaved } = model
// A new entity's draft: a blank resource, with the form's values as its edits.
const created = (fields?: string[]) => draftPayload(updateDraft(createDraft({ type: 'node--page', local: '1' }, { type: 'node--page' }), unsaved), fields)
const loaded = () => createDraft({ type: 'node--page', id: model.id }, model)

describe('the form\'s write, draftPayload()', () => {
  it('sends a new entity\'s type and the fields the form display shows, each relationship as its data, and no id', () => {
    expect(created(FIELDS)).toEqual({
      type: 'node--page',
      attributes: { title: 'About' },
      relationships: { uid: { data: model.relationships.uid.data } },
    })
  })

  it('sends every field without a field list, but no empty value a new entity has anyway', () => {
    expect(created()).toEqual({
      type: 'node--page',
      attributes: model.attributes,
      relationships: { uid: { data: model.relationships.uid.data } },
    })
  })

  it('leaves out a relationship whose data was never loaded, so saving never clears it', () => {
    const partial = { ...unsaved, relationships: { uid: { links: { self: { href: 'https://drupal.test/x' } } } } }
    expect(draftPayload(updateDraft(createDraft({ type: 'node--page', local: '1' }, { type: 'node--page' }), partial), FIELDS).relationships).toEqual({})
  })

  it('sends only the fields that changed since the entity was loaded, an emptied one as null', () => {
    expect(draftPayload(updateDraft(loaded(), { ...model, attributes: { ...model.attributes, title: 'About us' } }), FIELDS)).toEqual({ type: 'node--page', id: model.id, attributes: { title: 'About us' }, relationships: {} })
    expect(draftPayload(updateDraft(loaded(), { ...model, attributes: { ...model.attributes, title: null } }), FIELDS).attributes).toEqual({ title: null })
    const moved = { ...model, relationships: { ...model.relationships, uid: { data: null } } }
    expect(draftPayload(updateDraft(loaded(), moved), FIELDS)).toEqual({ type: 'node--page', id: model.id, attributes: {}, relationships: { uid: { data: null } } })
    expect(draftPayload(updateDraft(loaded(), model), FIELDS)).toEqual({ type: 'node--page', id: model.id, attributes: {}, relationships: {} })
  })
})
