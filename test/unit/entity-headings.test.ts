// cspell:ignore Crème brûlée crème cuisson Étape étape Straße Smørrebrød smorrebrod strasse (headings in other languages)
import { describe, expect, it, vi } from 'vitest'
import type { Schema } from '@druxt/schema/types'
import { addHeadingIds, entityHeadings, headingSlug, headingSubtree, treeHeadings } from '../../packages/entity/src/runtime/utils/headings'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

const text = (processed: string, summary = '') => ({ value: processed, format: 'basic_html', processed, summary })
const display = (fields: Array<[string, string, Record<string, unknown>?]>) => ({
  fields: fields.map(([id, type, settings = {}]) => ({ id, type, label: { text: id, position: 'hidden' }, settings: { config: {}, display: settings } })),
}) as unknown as Schema

describe('heading ids', () => {
  it('makes an id from a heading\'s text', () => {
    expect(headingSlug('Method & tips')).toBe('method-tips')
    expect(headingSlug('Crème  brûlée!')).toBe('creme-brulee')
    expect(headingSlug('Étape 2: cuisson')).toBe('etape-2-cuisson')
    expect(headingSlug('Straße und Smørrebrød')).toBe('strasse-und-smorrebrod')
    // A script with no ASCII letters leaves nothing to transliterate.
    expect(headingSlug('準備')).toBe('heading')
    expect(headingSlug('***')).toBe('heading')
  })

  it('adds an id to each h2 to h6 without one, deduplicated with a numeric suffix, and keeps an existing id', () => {
    const html = '<h1>Title</h1><h2>Method</h2><p>Mix.</p><h3 class="step">Method</h3><h2 id="own">Serve <em>warm</em></h2><h4>Method</h4>'
    const { html: out, headings } = addHeadingIds(html, 'body', new Set())
    expect(out).toBe('<h1>Title</h1><h2 id="method">Method</h2><p>Mix.</p><h3 id="method-1" class="step">Method</h3><h2 id="own">Serve <em>warm</em></h2><h4 id="method-2">Method</h4>')
    expect(headings).toEqual([
      { id: 'method', text: 'Method', level: 2, field: 'body' },
      { id: 'method-1', text: 'Method', level: 3, field: 'body' },
      { id: 'own', text: 'Serve warm', level: 2, field: 'body' },
      { id: 'method-2', text: 'Method', level: 4, field: 'body' },
    ])
  })

  // The words "id='intro'" inside a title are the title's text, never the heading's id.
  it('reads a heading\'s own id from its id attribute alone, never from another attribute\'s value', () => {
    const { html, headings } = addHeadingIds(`<h2 title="use id='intro'">Title</h2><h2 data-x='id="x"' id="own">Own</h2>`, 'body', new Set())
    expect(html).toBe(`<h2 id="title" title="use id='intro'">Title</h2><h2 data-x='id="x"' id="own">Own</h2>`)
    expect(headings.map((heading) => heading.id)).toEqual(['title', 'own'])
  })

  // A `>` in a quoted attribute value is the value's text. The start tag ends at the first `>` outside one.
  it('ends a heading\'s start tag outside a quoted attribute value, keeping the id and the text after it', () => {
    const own = addHeadingIds('<h2 title="a > b" id="own">Title</h2>', 'body', new Set())
    expect(own.html).toBe('<h2 title="a > b" id="own">Title</h2>')
    expect(own.headings).toEqual([{ id: 'own', text: 'Title', level: 2, field: 'body' }])
    const added = addHeadingIds('<h2 title="x > y">Read</h2><h3 data-a=\'>\'>More</h3>', 'body', new Set())
    expect(added.html).toBe('<h2 id="read" title="x > y">Read</h2><h3 id="more" data-a=\'>\'>More</h3>')
    expect(added.headings).toEqual([{ id: 'read', text: 'Read', level: 2, field: 'body' }, { id: 'more', text: 'More', level: 3, field: 'body' }])
    // An unclosed quote ends the start tag at the first >.
    expect(addHeadingIds('<h2 title="x>Read</h2>', 'body', new Set()).headings).toEqual([{ id: 'read', text: 'Read', level: 2, field: 'body' }])
  })

  // Every start tag here ends at the last `>`. Reading to it again for each of them would take seconds.
  it('reads a start tag once, however many headings start inside it', () => {
    const started = performance.now()
    const { headings } = addHeadingIds(`${'<h2 a=">"'.repeat(25_000)}</h2>`, 'body', new Set())
    expect(headings).toEqual([])
    expect(performance.now() - started).toBeLessThan(1000)
  })

  // A browser decodes an attribute's entities, so the id a link names is the decoded one.
  it('lists a heading\'s own id decoded, and leaves the HTML as it is', () => {
    const { html, headings } = addHeadingIds('<h2 id="a&amp;b">Title</h2>', 'body', new Set())
    expect(html).toBe('<h2 id="a&amp;b">Title</h2>')
    expect(headings[0]!.id).toBe('a&b')
    expect(entityHeadings({ attributes: { body: text('<h2 id="a&amp;b">A</h2>') } }, display([['body', 'text_default']])).headings[0]!.id).toBe('a&b')
  })

  it('starts each added id with a prefix, leaving an existing id as it is', () => {
    const { html } = addHeadingIds('<h2>Method</h2><h2 id="own">Serve</h2><h2>Method</h2>', 'body', new Set(), true, 'e1e1e1e1-')
    expect(html).toBe('<h2 id="e1e1e1e1-method">Method</h2><h2 id="own">Serve</h2><h2 id="e1e1e1e1-method-1">Method</h2>')
  })

  it('adds none when told not to, listing only the headings with their own id', () => {
    const { html, headings } = addHeadingIds('<h2>Method</h2><h2 id="own">Serve</h2>', 'body', new Set(), false)
    expect(html).toBe('<h2>Method</h2><h2 id="own">Serve</h2>')
    expect(headings).toEqual([{ id: 'own', text: 'Serve', level: 2, field: 'body' }])
  })
})

describe('entityHeadings()', () => {
  const schema = display([['body', 'text_default'], ['field_tips', 'text_default'], ['field_summary', 'text_summary_or_trimmed'], ['title', 'string']])

  it('lists the headings across the entity\'s text fields in display order, ids unique across them', () => {
    const model = { attributes: { body: text('<h2>Method</h2><h2>Serve</h2>'), field_tips: [text('<h2 id="serve">Tips</h2>'), text('<h3>Method</h3>')], field_summary: text('<h2>Long</h2>', 'Short'), title: '<h2>No</h2>' } }
    const { headings, markup } = entityHeadings(model, schema)
    expect(headings.map(({ id, field }) => [field, id])).toEqual([['body', 'method'], ['body', 'serve-1'], ['field_tips', 'serve'], ['field_tips', 'method-1']])
    expect(markup.body).toEqual(['<h2 id="method">Method</h2><h2 id="serve-1">Serve</h2>'])
    expect(markup.field_tips).toEqual(['<h2 id="serve">Tips</h2>', '<h3 id="method-1">Method</h3>'])
    // A summary renders as text, so it has no headings.
    expect(markup.field_summary).toEqual([undefined])
  })

  it('claims a heading\'s own id that follows a > in a quoted attribute value, so no added id repeats it', () => {
    const model = { attributes: { body: text('<h2>Method</h2>'), field_tips: text('<h2 title="a > b" id="method">Tips</h2>') } }
    expect(entityHeadings(model, schema).headings.map(({ id, text }) => [id, text])).toEqual([['method-1', 'Method'], ['method', 'Tips']])
  })

  it('gives the same ids every time, so the server and the browser agree', () => {
    const model = { attributes: { body: text('<h2>Method</h2><h2>Method</h2>') } }
    expect(entityHeadings(model, schema)).toEqual(entityHeadings(JSON.parse(JSON.stringify(model)), schema))
  })

  it('lists only what a trimmed text renders', () => {
    const trimmed = display([['body', 'text_trimmed', { trim_length: 10 }]])
    const { headings } = entityHeadings({ attributes: { body: text('<h2>Intro</h2><p>Some long text here.</p><h2>Later</h2>') } }, trimmed)
    expect(headings.map((heading) => heading.id)).toEqual(['intro'])
  })
})

describe('a heading subtree', () => {
  const text = (id: string) => ({ id, type: 'text_default', settings: { config: {}, display: {} } })
  const reference = (id: string, type: string, target: string, mode = 'default') => ({ id, type, settings: { display: { view_mode: mode }, storage: { target_type: target } } })
  const html = (processed: string) => ({ value: processed, processed })
  const page = { type: 'node--page', id: 'p1', attributes: { body: html('<h2>Intro</h2>') }, relationships: { field_sections: { data: [{ type: 'paragraph--text', id: 's1' }, { type: 'paragraph--text', id: 's2' }, { type: 'paragraph--text', id: 'gone' }] }, field_author: { data: { type: 'user--user', id: 'u1' } } } }
  const sections: Record<string, { type: string, id: string, attributes: Record<string, unknown>, relationships?: Record<string, { data?: unknown }> }> = {
    s1: { type: 'paragraph--text', id: 's1', attributes: { field_text: html('<h2>Method</h2><h3 id="tips">Tips</h3>') }, relationships: { field_nested: { data: { type: 'paragraph--text', id: 's3' } } } },
    s2: { type: 'paragraph--text', id: 's2', attributes: { field_text: html('<h2>Method</h2>') } },
    s3: { type: 'paragraph--text', id: 's3', attributes: { field_text: html('<h2>Intro</h2>') } },
  }
  const pageView = { fields: [text('body'), reference('field_author', 'entity_reference_label', 'user'), reference('field_sections', 'entity_reference_revisions_entity_view', 'paragraph', 'full')] }
  const sectionView = { fields: [text('field_text'), reference('field_nested', 'entity_reference_entity_view', 'paragraph')] }
  const read = vi.fn(async (type: string, _mode: string) => (type === 'paragraph--text' ? sectionView : undefined) as never)
  const find = (type: string, id: string) => sections[id]

  it('lists the root, then each entity rendered inside it in a view mode, in document order and once', async () => {
    const entries = await headingSubtree(page as never, pageView as never, { find, read })
    expect(entries).toEqual([
      { type: 'node--page', id: 'p1', schema: '' },
      { type: 'paragraph--text', id: 's1', schema: 'paragraph--text--full--view', parent: 'node--page:p1', field: 'field_sections' },
      { type: 'paragraph--text', id: 's3', schema: 'paragraph--text--default--view', parent: 'paragraph--text:s1', field: 'field_nested' },
      { type: 'paragraph--text', id: 's2', schema: 'paragraph--text--full--view', parent: 'node--page:p1', field: 'field_sections' },
    ])
    // A label's target is no entity rendered inside, and a target that cannot be found is left out.
    expect(read).not.toHaveBeenCalledWith('user--user', expect.anything())
    expect(entries.some((entry) => entry.id === 'gone')).toBe(false)
  })

  it('gives the subtree\'s headings ids from one counter, each naming its entity, and the markup by entity', () => {
    const tree = treeHeadings([
      { type: 'node--page', id: 'p1', model: page, schema: pageView as never },
      { type: 'paragraph--text', id: 's1', model: sections.s1!, schema: sectionView as never },
      { type: 'paragraph--text', id: 's3', model: sections.s3!, schema: sectionView as never },
      { type: 'paragraph--text', id: 's2', model: sections.s2!, schema: sectionView as never },
    ])
    expect(tree.headings.map((heading) => [heading.id, heading.entity!.id])).toEqual([['intro', 'p1'], ['method', 's1'], ['tips', 's1'], ['intro-1', 's3'], ['method-1', 's2']])
    expect(tree.markup['paragraph--text:s2']).toEqual({ field_text: ['<h2 id="method-1">Method</h2>'] })
    expect(tree.markup['node--page:p1']).toEqual({ body: ['<h2 id="intro">Intro</h2>'] })
    expect(treeHeadings([{ type: 'node--page', id: 'p1', model: page, schema: pageView as never }], { prefix: 'e1e1e1e1-' }).headings[0]!.id).toBe('e1e1e1e1-intro')
  })

  // A display that places its paragraphs before its body renders their headings first.
  it('gives ids in the order the fields render, with a nested entity at the field it renders in', async () => {
    const lead = { type: 'node--page', id: 'p2', attributes: { body: html('<h2>Method</h2>') }, relationships: { field_sections: { data: [{ type: 'paragraph--text', id: 's2' }] } } }
    const leadView = { fields: [reference('field_sections', 'entity_reference_revisions_entity_view', 'paragraph'), text('body')] }
    const entries = await headingSubtree(lead as never, leadView as never, { find, read })
    const tree = treeHeadings(entries.map((entry) => ({ ...entry, model: entry.id === 'p2' ? lead : sections[entry.id]!, schema: (entry.id === 'p2' ? leadView : sectionView) as never })))
    expect(tree.headings.map((heading) => [heading.id, heading.entity!.id])).toEqual([['method', 's2'], ['method-1', 'p2']])
    expect(tree.markup['node--page:p2']).toEqual({ body: ['<h2 id="method-1">Method</h2>'] })
  })

  // A formatter Druxt does not know, on a relationship whose bundles are all open, renders its targets inside.
  it('walks a reference a formatter Druxt does not know renders, though its target bundles are unrestricted', async () => {
    const open = { type: 'node--page', id: 'p3', attributes: {}, relationships: { field_related: { data: [{ type: 'paragraph--text', id: 's2' }] } } }
    const openView = { fields: [{ id: 'field_related', type: 'contrib_formatter', settings: { display: {}, storage: { target_type: 'paragraph' } } }] }
    const entries = await headingSubtree(open as never, openView as never, { find, read })
    expect(entries.map((entry) => entry.id)).toEqual(['p3', 's2'])
  })

  // Two fields reference one entity. The first renders it in a display the build left out, the second in `default`.
  it('lists an entity at the first reference whose display can be read', async () => {
    const twice = { type: 'node--page', id: 'p4', attributes: {}, relationships: { field_a: { data: { type: 'paragraph--text', id: 's2' } }, field_b: { data: { type: 'paragraph--text', id: 's2' } } } }
    const twiceView = { fields: [reference('field_a', 'entity_reference_entity_view', 'paragraph', 'excluded'), reference('field_b', 'entity_reference_entity_view', 'paragraph')] }
    const byMode = async (type: string, mode: string) => (mode === 'excluded' ? undefined : sectionView) as never
    const entries = await headingSubtree(twice as never, twiceView as never, { find, read: byMode })
    expect(entries).toEqual([
      { type: 'node--page', id: 'p4', schema: '' },
      { type: 'paragraph--text', id: 's2', schema: 'paragraph--text--default--view', parent: 'node--page:p4', field: 'field_b' },
    ])
  })

  it('seeds entityHeadings() with ids already taken', () => {
    expect(entityHeadings(page, pageView as never, { used: new Set(['intro']) }).headings[0]!.id).toBe('intro-1')
  })
})

// A field's id is Drupal's own name. It can be one every object inherits a member for, such as `constructor`.
describe.each(INHERITED_KEYS)('entityHeadings(), with a text field named %s', (name) => {
  // A map cannot keep markup under two of the names, so such a field gets none.
  const kept = !UNKEPT_KEYS.includes(name)

  it('reads the text the entity has for it, and none when it has no such field', () => {
    // `Object.fromEntries()` makes the field the entity's own, `__proto__` too, as `JSON.parse()` does.
    const held = entityHeadings({ attributes: Object.fromEntries([[name, text('<h2>Method</h2>')], ['body', text('<h2>Serve</h2>')]]) }, display([[name, 'text_default'], ['body', 'text_default']]))
    expect(Object.getPrototypeOf(held.markup)).toBe(Object.prototype)
    expect(Object.keys(held.markup)).toEqual(kept ? [name, 'body'] : ['body'])
    expect(held.headings.map((heading) => heading.id)).toEqual(kept ? ['method', 'serve'] : ['serve'])
    const none = entityHeadings({ attributes: { body: text('<h2>Serve</h2>') } }, display([[name, 'text_default'], ['body', 'text_default']]))
    expect(Object.entries(none.markup)).toEqual(kept ? [[name, []], ['body', ['<h2 id="serve">Serve</h2>']]] : [['body', ['<h2 id="serve">Serve</h2>']]])
    expect(none.headings.map((heading) => heading.id)).toEqual(['serve'])
  })
})
