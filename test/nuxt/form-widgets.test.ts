// cspell:ignore brulee brûlée Brûlée Crème (a recipe in the fixture)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtEditStore } from '@druxt/core/edit-store'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtEntityFormComponent from '../../packages/entity/src/runtime/components/DruxtEntityForm'
import DruxtEntityFormButtonsComponent from '../../packages/entity/src/runtime/components/DruxtEntityFormButtons'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { renderChoices } from '../../packages/entity/src/runtime/render'
import { BASE_URL, drupal, index, individual, json, requested } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

// The widgets Drupal core ships, each with its basic default: a recipe's form display with one field per widget.

enableAutoUnmount(afterEach)

const RECIPE = 'c0c0c0c0-0000-4000-8000-000000000001'
const EASY_CATEGORY = 'c0c0c0c0-0000-4000-8000-000000000002'
const MAINS_CATEGORY = 'c0c0c0c0-0000-4000-8000-000000000003'
const PASTRY = 'c0c0c0c0-0000-4000-8000-000000000004'
const EGG = 'c0c0c0c0-0000-4000-8000-000000000005'
const NEW_TAG = 'c0c0c0c0-0000-4000-8000-000000000006'
const PHOTO = 'c0c0c0c0-0000-4000-8000-000000000007'
const THUMB = 'c0c0c0c0-0000-4000-8000-000000000008'
const FRENCH = 'c0c0c0c0-0000-4000-8000-000000000009'
const PUBLISHED = 'c0c0c0c0-0000-4000-8000-00000000000b'
const ARTICLE = 'c0c0c0c0-0000-4000-8000-00000000000c'

/** A form display field's schema. */
const field = (id: string, type: string | null, extra: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) => ({
  id,
  description: '',
  label: { text: id.startsWith('field_') ? id.replace(/^field_/, '').replace(/^./, (c) => c.toUpperCase()) : null, position: 'above' },
  cardinality: 1,
  required: false,
  type,
  weight: 0,
  settings: { config: {}, display: {}, storage: {}, ...settings },
  thirdPartySettings: {},
  ...extra,
})
const reference = (target: string, bundles: string[], extra: Record<string, unknown> = {}) => ({
  storage: { target_type: target },
  config: { handler_settings: { target_bundles: Object.fromEntries(bundles.map((bundle) => [bundle, bundle])), ...extra } },
})

const recipeForm = {
  id: 'node--recipe--default--form',
  resourceType: 'node--recipe',
  fields: [
    field('title', 'string_textfield', { required: true, label: { text: null, position: 'above' } }),
    field('field_email', 'email_default'),
    field('field_site', 'uri'),
    field('field_phone', 'telephone_default'),
    field('field_tagline', 'text_textfield'),
    field('body', 'text_textarea_with_summary', { label: { text: 'Body', position: 'above' } }, { config: { display_summary: true } }),
    field('field_when', 'daterange_default', {}, { storage: { datetime_type: 'date' } }),
    field('path', 'path'),
    field('langcode', 'language_select'),
    field('moderation_state', 'moderation_state_default'),
    field('field_difficulty', 'options_select', {}, { storage: { allowed_values: [{ value: 'easy', label: 'Easy' }, { value: 'hard', label: 'Hard' }] } }),
    field('field_diets', 'options_buttons', { cardinality: -1 }, { storage: { allowed_values: [{ value: 'vegan', label: 'Vegan' }, { value: 'gluten_free', label: 'Gluten free' }] } }),
    field('field_featured', 'options_buttons', {}, { config: { on_label: 'Featured', off_label: 'Not featured' } }),
    field('field_category', 'options_buttons', {}, reference('taxonomy_term', ['recipe_category'], { sort: { field: 'name' } })),
    field('field_cuisine', 'options_select', {}, reference('taxonomy_term', ['cuisine'])),
    field('field_tags', 'entity_reference_autocomplete_tags', { cardinality: -1 }, { ...reference('taxonomy_term', ['tags'], { auto_create: true }), display: { match_operator: 'CONTAINS', match_limit: 5 } }),
    field('field_media_image', 'media_library_widget', {}, reference('media', ['image'])),
    field('field_file', 'file_generic', {}, { storage: { target_type: 'file' } }),
    field('layout_builder__layout', 'layout_builder_widget'),
    field('url_redirects', null),
  ],
  groups: [],
  config: { entityType: 'node', bundle: 'recipe', mode: 'default', schemaType: 'form', filter: [], href: '' },
} as unknown as Schema

// An article's form: a field of the same id as the recipe's, pointing at another vocabulary.
const articleForm = {
  id: 'node--article--default--form',
  resourceType: 'node--article',
  fields: [field('title', 'string_textfield'), field('field_category', 'options_buttons', {}, reference('taxonomy_term', ['tags']))],
  groups: [],
  config: { entityType: 'node', bundle: 'article', mode: 'default', schemaType: 'form', filter: [], href: '' },
} as unknown as Schema

const recipe: FakeResource = {
  type: 'node--recipe',
  id: RECIPE,
  links: { self: { href: `${BASE_URL}/jsonapi/node/recipe/${RECIPE}` } },
  attributes: {
    title: 'Crème brûlée',
    langcode: 'en',
    field_email: 'chef@example.com',
    field_site: 'https://example.com',
    field_phone: '+61 2 1234 5678',
    field_tagline: { value: 'Rich', format: 'plain_text' },
    body: { value: '<p>Method</p>', format: 'basic_html', summary: 'Short', processed: '<p>Method</p>' },
    field_when: { value: '2026-10-01', end_value: '2026-10-02' },
    path: { alias: '/recipes/creme-brulee', pid: 4, langcode: 'en' },
    moderation_state: 'draft',
    field_difficulty: 'hard',
    field_diets: ['vegan'],
    field_featured: true,
  },
  relationships: {
    field_category: { data: { type: 'taxonomy_term--recipe_category', id: MAINS_CATEGORY } },
    field_cuisine: { data: { type: 'taxonomy_term--cuisine', id: FRENCH } },
    field_tags: { data: [{ type: 'taxonomy_term--tags', id: PASTRY }] },
    field_media_image: { data: { type: 'media--image', id: PHOTO } },
    field_file: { data: null },
  },
}

const term = (type: string, id: string, name: string): FakeResource => ({ type, id, links: { self: { href: `${BASE_URL}/jsonapi/${type.replace('--', '/')}/${id}` } }, attributes: { name, path: { alias: null }, drupal_internal__tid: 1 } })
const collection = (data: FakeResource[], included: FakeResource[] = []) => json({ data, included, links: {} })
const languages = () => collection([
  { type: 'configurable_language--configurable_language', id: 'l1', attributes: { drupal_internal__id: 'es', label: 'Spanish', weight: 1 } },
  { type: 'configurable_language--configurable_language', id: 'l2', attributes: { drupal_internal__id: 'en', label: 'English', weight: 0 } },
  { type: 'configurable_language--configurable_language', id: 'l3', attributes: { drupal_internal__id: 'und', label: 'Not specified', weight: 2 } },
])
const workflow = () => collection([{
  type: 'workflow--workflow',
  id: 'w1',
  attributes: {
    type_settings: {
      states: { draft: { label: 'Draft' }, review: { label: 'In review' }, published: { label: 'Published' }, archived: { label: 'Archived' } },
      transitions: {
        create_new_draft: { from: ['draft', 'published'], to: 'draft', weight: 0 },
        review: { from: ['draft'], to: 'review', weight: 1 },
        publish: { from: ['draft', 'review'], to: 'published', weight: 2 },
        archive: { from: ['published'], to: 'archived', weight: 3 },
      },
      entity_types: { node: ['recipe'] },
      default_moderation_state: 'draft',
    },
  },
}])
// The categories in Drupal's order, which is not the names' order.
const categories = [term('taxonomy_term--recipe_category', MAINS_CATEGORY, 'Main courses'), term('taxonomy_term--recipe_category', EASY_CATEGORY, 'Desserts')]
const tags = [term('taxonomy_term--tags', PASTRY, 'Pastry'), term('taxonomy_term--tags', EGG, 'Egg')]

let calls: Call[]
type Reply = Parameters<typeof drupal>[0][string]
const sent = (call?: Call) => JSON.parse(String(call?.body)) as { data: Record<string, unknown> }
const writes = () => calls.filter((call) => call.method === 'POST' || call.method === 'PATCH')
const params = (call: Call) => new URL(call.url).searchParams

const site = (routes: Record<string, Reply> = {}) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--recipe', 'node--article', 'configurable_language--configurable_language', 'workflow--workflow', 'taxonomy_term--recipe_category', 'taxonomy_term--cuisine', 'taxonomy_term--tags', 'media--image', 'file--file']),
    [`GET /jsonapi/node/recipe/${RECIPE}`]: individual(recipe),
    'GET /jsonapi/configurable_language/configurable_language': languages,
    'GET /jsonapi/workflow/workflow': workflow,
    'GET /jsonapi/taxonomy_term/recipe_category': () => collection(categories),
    [`GET /jsonapi/taxonomy_term/recipe_category/${MAINS_CATEGORY}`]: individual(categories[0]!),
    'GET /jsonapi/taxonomy_term/cuisine': () => collection([term('taxonomy_term--cuisine', FRENCH, 'French'), term('taxonomy_term--cuisine', 'c0c0c0c0-0000-4000-8000-00000000000a', 'Thai')]),
    [`GET /jsonapi/taxonomy_term/cuisine/${FRENCH}`]: individual(term('taxonomy_term--cuisine', FRENCH, 'French')),
    'GET /jsonapi/taxonomy_term/tags': (call) => {
      const search = (params(call).get('filter[name][value]') || '').toLowerCase()
      return collection(tags.filter((tag) => String(tag.attributes!.name).toLowerCase().includes(search)))
    },
    [`GET /jsonapi/taxonomy_term/tags/${PASTRY}`]: individual(tags[0]!),
    'POST /jsonapi/taxonomy_term/tags': (call) => json({ data: { ...sent(call).data, id: NEW_TAG } }, 201),
    'GET /jsonapi/media/image': (call) => collection(
      [{ type: 'media--image', id: PHOTO, attributes: { name: 'Brûlée photo' }, relationships: { thumbnail: { data: { type: 'file--file', id: THUMB, meta: { width: 1600, height: 1200, alt: 'Brûlée' } } } } }]
        .filter((item) => item.attributes.name.toLowerCase().includes((params(call).get('filter[name][value]') || '').toLowerCase())),
      [{ type: 'file--file', id: THUMB, attributes: { uri: { url: '/sites/default/files/brulee.jpg' } } }],
    ),
    [`GET /jsonapi/media/image/${PHOTO}`]: individual({ type: 'media--image', id: PHOTO, links: { self: { href: `${BASE_URL}/jsonapi/media/image/${PHOTO}` } }, attributes: { name: 'Brûlée photo' }, relationships: { thumbnail: { data: { type: 'file--file', id: THUMB } } } }, [{ type: 'file--file', id: THUMB, attributes: { uri: { url: '/sites/default/files/brulee.jpg' } } }]),
    [`GET /jsonapi/node/recipe/${PUBLISHED}`]: individual({ ...recipe, id: PUBLISHED, links: { self: { href: `${BASE_URL}/jsonapi/node/recipe/${PUBLISHED}` } }, attributes: { ...recipe.attributes, title: 'Published', moderation_state: 'published' } }),
    [`GET /jsonapi/node/article/${ARTICLE}`]: individual({ type: 'node--article', id: ARTICLE, links: { self: { href: `${BASE_URL}/jsonapi/node/article/${ARTICLE}` } }, attributes: { title: 'Article' }, relationships: { field_category: { data: null } } }),
    [`PATCH /jsonapi/node/recipe/${RECIPE}`]: (call) => json({ data: { ...recipe, ...sent(call).data, attributes: { ...recipe.attributes, ...(sent(call).data.attributes as object) } } }),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

// Every warning the file logs: the codes are logged once per process, so in whichever test first renders the form.
const warned: string[] = []

const warn = console.warn
afterAll(() => {
  console.warn = warn
})

beforeAll(() => {
  console.warn = (...args: unknown[]) => {
    warned.push(String(args[0]))
    if (!String(args[0]).startsWith('[druxt] DRUXT_E0400')) warn(...args)
  }
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
  app.component('DruxtEntityForm', DruxtEntityFormComponent)
  app.component('DruxtEntityFormButtons', DruxtEntityFormButtonsComponent)
})

beforeEach(() => {
  // Each test's fields load afresh: fields with the same widget and id share their data, as they do on a page.
  clearNuxtData()
  // No drafts from an earlier test, as after a sign-out: a plain cache clear keeps unsaved edits.
  useDruxtStore().clearCache({ drafts: true })
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    if (id === recipeForm.id) return recipeForm
    if (id === articleForm.id) return articleForm
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  site()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const mountRecipe = async (): Promise<VueWrapper> => {
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--recipe', uuid: RECIPE })]),
  }), { attachTo: document.body })
  await settle(() => expect((wrapper.find('input[name="title[0]"]').element as HTMLInputElement | undefined)?.value).toBe('Crème brûlée'))
  // The pipeline's reads settle, so none outlives the test.
  await settle(() => expect(wrapper.findAll('[data-druxt-field="langcode"] option')).toHaveLength(4))
  await settle()
  return wrapper
}
const widget = (wrapper: VueWrapper, id: string) => wrapper.find(`[data-druxt-field="${id}"]`)
const value = (wrapper: VueWrapper, selector: string) => (wrapper.find(selector).element as HTMLInputElement).value
const submit = async (wrapper: VueWrapper) => {
  await wrapper.find('form').trigger('submit')
}

describe('form widget defaults', () => {
  it('renders a native control for each core widget, each named by its field and delta', async () => {
    const wrapper = await mountRecipe()
    expect(wrapper.find('form').attributes('novalidate')).toBeDefined()
    expect(wrapper.find('input[name="field_email[0]"]').attributes('type')).toBe('email')
    expect(wrapper.find('input[name="field_site[0]"]').attributes('type')).toBe('url')
    expect(wrapper.find('input[name="field_phone[0]"]').attributes('type')).toBe('tel')
    expect(value(wrapper, 'input[name="field_phone[0]"]')).toBe('+61 2 1234 5678')
    // A formatted text field's text input.
    expect(wrapper.find('input[name="field_tagline[0]"]').attributes('type')).toBe('text')
    expect(value(wrapper, 'input[name="field_tagline[0]"]')).toBe('Rich')
    // A body with its summary: the summary's textarea, then the body's, each labelled.
    const body = widget(wrapper, 'body')
    expect(body.element.tagName).toBe('FIELDSET')
    expect(body.findAll('textarea').map((area) => [area.attributes('name'), (area.element as HTMLTextAreaElement).value])).toEqual([['body[0][summary]', 'Short'], ['body[0]', '<p>Method</p>']])
    expect(body.findAll('label').map((label) => label.text())).toEqual(['Summary', 'Body'])
    // A date range: a start and an end date.
    expect(widget(wrapper, 'field_when').findAll('input').map((item) => [item.attributes('type'), (item.element as HTMLInputElement).value])).toEqual([['date', '2026-10-01'], ['date', '2026-10-02']])
    expect(widget(wrapper, 'field_when').findAll('label').map((label) => label.text())).toEqual(['Start date', 'End date'])
    // The URL alias.
    expect(value(wrapper, 'input[name="path[0]"]')).toBe('/recipes/creme-brulee')
  })

  it('labels the core base fields as Drupal does, and marks a required control', async () => {
    const wrapper = await mountRecipe()
    expect(widget(wrapper, 'title').find('label').text()).toBe('Title')
    expect(widget(wrapper, 'langcode').find('label').text()).toBe('Language')
    expect(widget(wrapper, 'path').find('label').text()).toBe('URL alias')
    expect(widget(wrapper, 'moderation_state').find('label').text()).toBe('Moderation state')
    const title = wrapper.find('input[name="title[0]"]')
    expect(title.attributes('required')).toBeDefined()
    expect(title.attributes('aria-required')).toBe('true')
  })

  it('writes the alias, the summary and a date range back to the model, keeping the rest', async () => {
    const wrapper = await mountRecipe()
    await wrapper.find('input[name="path[0]"]').setValue('/recipes/brulee')
    await wrapper.find('textarea[name="body[0][summary]"]').setValue('Shorter')
    await wrapper.findAll('[data-druxt-field="field_when"] input')[1]!.setValue('2026-10-03')
    await submit(wrapper)
    await settle(() => expect(writes()).toHaveLength(1))
    expect(sent(writes()[0]).data.attributes).toEqual({
      path: { alias: '/recipes/brulee', pid: 4, langcode: 'en' },
      body: { value: '<p>Method</p>', format: 'basic_html', summary: 'Shorter', processed: '<p>Method</p>' },
      field_when: { value: '2026-10-01', end_value: '2026-10-03' },
    })
  })

  it('selects the language from the site\'s languages, by their labels', async () => {
    const wrapper = await mountRecipe()
    await settle(() => expect(widget(wrapper, 'langcode').findAll('option')).toHaveLength(4))
    const select = widget(wrapper, 'langcode').find('select')
    expect(select.findAll('option').map((option) => [option.attributes('value'), option.text()])).toEqual([['', '- None -'], ['en', 'English'], ['es', 'Spanish'], ['und', 'Not specified']])
    expect((select.element as HTMLSelectElement).value).toBe('en')
  })

  it('offers the moderation states the workflow allows from the current one, or a text input when it is not readable', async () => {
    const wrapper = await mountRecipe()
    await settle(() => expect(widget(wrapper, 'moderation_state').find('select').exists()).toBe(true))
    expect(widget(wrapper, 'moderation_state').findAll('option').map((option) => option.text())).toEqual(['Draft', 'In review', 'Published'])
    expect(widget(wrapper, 'moderation_state').find('textarea').exists()).toBe(false)
    wrapper.unmount()

    site({ 'GET /jsonapi/workflow/workflow': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    clearNuxtData()
    useDruxtStore().clearCache()
    const denied = await mountRecipe()
    const control = widget(denied, 'moderation_state').find('input')
    expect(control.attributes('type')).toBe('text')
    // Development says why, once, naming the permission.
    expect(warned.filter((message) => message.startsWith('[druxt] DRUXT_E04007'))).toHaveLength(1)
    const notes = ((useNuxtApp().$druxtDevtools as { channel: { snapshot: () => { modules: Array<{ notes: Array<{ kind: string }> }> } } }).channel.snapshot().modules).flatMap((m) => m.notes)
    expect(notes.map((note) => note.kind)).toContain('moderation-workflow-unreadable:moderation_state')
    expect((control.element as HTMLInputElement).value).toBe('draft')
    expect(widget(denied, 'moderation_state').find('textarea').exists()).toBe(false)
  })

  it('offers the moderation transitions the form schema carries, when the reader may not read the workflow', async () => {
    site({ 'GET /jsonapi/workflow/workflow': () => json({ data: [], meta: { omitted: {} } }) })
    const workflowSettings = { states: { draft: { label: 'Draft' }, published: { label: 'Published' } }, transitions: { publish: { from: ['draft'], to: 'published', weight: 0 } }, default_moderation_state: 'draft' }
    const moderated = { ...recipeForm, fields: recipeForm.fields.map((item) => (item.id === 'moderation_state' ? { ...item, settings: { ...item.settings, workflow: workflowSettings } } : item)) } as Schema
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => moderated)
    const wrapper = await mountRecipe()
    await settle(() => expect(widget(wrapper, 'moderation_state').find('select').exists()).toBe(true))
    expect(widget(wrapper, 'moderation_state').findAll('option').map((option) => [option.attributes('value'), option.text()])).toEqual([['draft', 'Draft'], ['published', 'Published']])
    // JSON:API names no user's permitted transitions, so development notes that every one is listed.
    const notes = ((useNuxtApp().$druxtDevtools as { channel: { snapshot: () => { modules: Array<{ notes: Array<{ kind: string }> }> } } }).channel.snapshot().modules).flatMap((m) => m.notes)
    expect(notes.map((note) => note.kind)).toContain('moderation-transitions:moderation_state')
  })

  describe('lists', () => {
    it('shows a list\'s labels, not its keys, in a select and in buttons', async () => {
      const wrapper = await mountRecipe()
      const select = widget(wrapper, 'field_difficulty').find('select')
      expect(select.findAll('option').map((option) => [option.attributes('value'), option.text()])).toEqual([['', '- None -'], ['easy', 'Easy'], ['hard', 'Hard']])
      expect((select.element as HTMLSelectElement).value).toBe('hard')
      // Several values: checkboxes. One value: radios, with N/A when it is optional.
      const diets = widget(wrapper, 'field_diets')
      expect(diets.element.tagName).toBe('FIELDSET')
      expect(diets.findAll('input').map((item) => [item.attributes('type'), item.attributes('value'), (item.element as HTMLInputElement).checked])).toEqual([['checkbox', 'vegan', true], ['checkbox', 'gluten_free', false]])
      expect(diets.findAll('label').map((label) => label.text())).toEqual(['Vegan', 'Gluten free'])
      const featured = widget(wrapper, 'field_featured')
      expect(featured.findAll('input').map((item) => [item.attributes('type'), (item.element as HTMLInputElement).checked])).toEqual([['radio', false], ['radio', true], ['radio', false]])
      expect(featured.findAll('label').map((label) => label.text())).toEqual(['N/A', 'Featured', 'Not featured'])
    })

    it('writes the stored keys and values back', async () => {
      const wrapper = await mountRecipe()
      await widget(wrapper, 'field_difficulty').find('select').setValue('easy')
      await widget(wrapper, 'field_diets').findAll('input')[1]!.setValue(true)
      await widget(wrapper, 'field_featured').findAll('input')[2]!.setValue(true)
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.attributes).toEqual({ field_difficulty: 'easy', field_diets: ['vegan', 'gluten_free'], field_featured: false })
    })
  })

  describe('references', () => {
    it('lists a reference\'s candidates as buttons, sorted by name in the language', async () => {
      const wrapper = await mountRecipe()
      await settle(() => expect(widget(wrapper, 'field_category').findAll('input')).toHaveLength(3))
      const category = widget(wrapper, 'field_category')
      expect(category.findAll('label').map((label) => label.text())).toEqual(['N/A', 'Desserts', 'Main courses'])
      expect(category.findAll('input').map((item) => (item.element as HTMLInputElement).checked)).toEqual([false, false, true])
      const read = calls.find((call) => call.url.includes('/taxonomy_term/recipe_category?'))!
      expect(params(read).get('fields[taxonomy_term--recipe_category]')).toBe('name')
    })

    it('saves a buttons choice with its type after hydrating from the server\'s payload, with no candidate read', async () => {
      // The server's render, whose payload the browser hydrates from.
      const server = await mountRecipe()
      await settle(() => expect(widget(server, 'field_category').findAll('input')).toHaveLength(3))
      const data = { ...useNuxtApp().payload.data }
      server.unmount()
      // Nuxt drops an unmounted module's data after a tick: the browser starts after that.
      await settle()
      const nuxtApp = useNuxtApp()
      // A fresh browser: no async data of its own, only the server's payload.
      const cached = (nuxtApp as unknown as { _asyncData: Record<string, unknown> })._asyncData
      for (const key of Object.keys(cached)) delete cached[key]
      Object.assign(nuxtApp.payload.data, data)
      // The browser reads no candidates: the payload carries them.
      const before = calls.length
      nuxtApp.isHydrating = true
      let wrapper: VueWrapper
      try {
        wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--recipe', uuid: RECIPE })]) }), { attachTo: document.body })
        await settle(() => expect(widget(wrapper, 'field_category').findAll('input')).toHaveLength(3))
      } finally {
        nuxtApp.isHydrating = false
      }
      expect(requested(calls.slice(before)).filter((call) => call.includes('/taxonomy_term/recipe_category?'))).toEqual([])
      await widget(wrapper, 'field_category').findAll('input')[1]!.setValue(true)
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.relationships).toEqual({ field_category: { data: { type: 'taxonomy_term--recipe_category', id: EASY_CATEGORY } } })
    })

    it('shows a select\'s current value with no candidate request, and lists the candidates on first focus', async () => {
      const wrapper = await mountRecipe()
      const select = widget(wrapper, 'field_cuisine').find('select')
      await settle(() => expect(select.findAll('option').map((option) => option.text())).toEqual(['- None -', 'French']))
      expect(requested(calls).filter((call) => call.startsWith('GET /jsonapi/taxonomy_term/cuisine?'))).toEqual([])
      await select.trigger('focus')
      await settle(() => expect(select.findAll('option').map((option) => option.text())).toEqual(['- None -', 'French', 'Thai']))
      expect((select.element as HTMLSelectElement).value).toBe(FRENCH)
    })

    it('searches instead of listing beyond 200 candidates, for a select and for buttons', async () => {
      // A vocabulary of 250 terms, 50 a page, as JSON:API pages it.
      const pager = (type: string) => (call: Call) => {
        const offset = Number(params(call).get('page[offset]') || 0)
        const search = params(call).get(`filter[name][value]`)
        const all = Array.from({ length: 250 }, (_, i) => term(type, `c0c0c0c0-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`, `Term ${i}`))
        const matched = search ? all.filter((item) => String(item.attributes!.name).includes(search)) : all
        const page = matched.slice(offset, offset + 50)
        return json({ data: page, links: offset + 50 < matched.length ? { next: { href: `${BASE_URL}/jsonapi/x?page%5Boffset%5D=${offset + 50}` } } : {} })
      }
      site({ 'GET /jsonapi/taxonomy_term/recipe_category': pager('taxonomy_term--recipe_category'), 'GET /jsonapi/taxonomy_term/cuisine': pager('taxonomy_term--cuisine') })
      const wrapper = await mountRecipe()
      const reads = (type: string) => calls.filter((call) => call.url.includes(`/taxonomy_term/${type}?`))
      // Buttons: listed as the form renders, then a search box.
      await settle(() => expect(widget(wrapper, 'field_category').find('input[role="combobox"]').exists()).toBe(true))
      expect(reads('recipe_category')).toHaveLength(5)
      // A select: on first focus, then a search box.
      await widget(wrapper, 'field_cuisine').find('select').trigger('focus')
      await settle(() => expect(widget(wrapper, 'field_cuisine').find('input[role="combobox"]').exists()).toBe(true))
      expect(reads('cuisine')).toHaveLength(5)
      await widget(wrapper, 'field_category').find('input[role="combobox"]').setValue('Term 24')
      await settle(() => expect(widget(wrapper, 'field_category').findAll('[role="option"]').length).toBeGreaterThan(0))
      expect(params(reads('recipe_category').at(-1)!).get('filter[name][value]')).toBe('Term 24')
    })

    it('shows read-only labels when the reader may not list the target', async () => {
      site({ 'GET /jsonapi/taxonomy_term/recipe_category': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
      const wrapper = await mountRecipe()
      await settle(() => expect(widget(wrapper, 'field_category').find('li').text()).toBe('Main courses'))
      expect(widget(wrapper, 'field_category').find('input').exists()).toBe(false)
    })

    // A refusal has its own output, the labels alone. Any other failure would leave an empty widget with no word.
    it('notes in development a candidates read that fails without a refusal, once per field, and keeps the widget', async () => {
      site({
        'GET /jsonapi/taxonomy_term/recipe_category': () => json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500),
        'GET /jsonapi/taxonomy_term/tags': () => { throw new TypeError('fetch failed') },
      })
      const unreadable = () => warned.filter((message) => message.startsWith('[druxt] DRUXT_E04009'))
      const notes = () => ((useNuxtApp().$druxtDevtools as { channel: { snapshot: () => { modules: Array<{ notes: Array<{ kind: string }> }> } } }).channel.snapshot().modules).flatMap((m) => m.notes).map((note) => note.kind)
      const wrapper = await mountRecipe()
      // Buttons list their candidates as the form renders.
      await settle(() => expect(unreadable()).toHaveLength(1))
      expect(unreadable()[0]).toContain('field_category')
      expect(unreadable()[0]).toContain('Drupal answered 500')
      expect(notes()).toContain('candidates-unreadable:field_category')
      // A picker searches as the user types: each failed search is the same note, logged once.
      const search = widget(wrapper, 'field_tags').find('input[role="combobox"]')
      await search.setValue('eg')
      await settle(() => expect(unreadable()).toHaveLength(2))
      await search.setValue('egg')
      await settle()
      expect(unreadable()).toHaveLength(2)
      expect(unreadable()[1]).toContain('field_tags')
      expect(unreadable()[1]).toContain('Drupal gave no answer')
      expect(notes()).toContain('candidates-unreadable:field_tags')
      expect(widget(wrapper, 'field_tags').find('input[role="combobox"]').exists()).toBe(true)
    })

    it('picks tags: removable labels, a search by name as the user types, and an Add entry that creates the term before the save', async () => {
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      await settle(() => expect(tagsWidget.find('ul li span').text()).toBe('Pastry'))
      expect(tagsWidget.find('button').attributes('aria-label')).toBe('Remove Pastry')
      const search = tagsWidget.find('input[role="combobox"]')
      await search.setValue('eg')
      await settle(() => expect(tagsWidget.findAll('[role="option"]').map((option) => option.text())).toEqual(['Egg', 'Add “eg”']))
      const read = calls.filter((call) => call.url.includes('/taxonomy_term/tags?')).at(-1)!
      expect([params(read).get('filter[name][operator]'), params(read).get('filter[name][value]'), params(read).get('page[limit]')]).toEqual(['CONTAINS', 'eg', '6'])
      await tagsWidget.findAll('[role="option"]')[0]!.trigger('click')
      await settle(() => expect(tagsWidget.findAll('ul li span').map((item) => item.text())).toEqual(['Pastry', 'Egg']))

      await search.setValue('Brûlée')
      await settle(() => expect(tagsWidget.findAll('[role="option"]').map((option) => option.text())).toEqual(['Add “Brûlée”']))
      await tagsWidget.find('[role="option"]').trigger('click')
      await tagsWidget.find('button[aria-label="Remove Pastry"]').trigger('click')
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(2))
      expect(writes().map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual(['POST /jsonapi/taxonomy_term/tags', `PATCH /jsonapi/node/recipe/${RECIPE}`])
      expect(sent(writes()[0]).data).toEqual({ type: 'taxonomy_term--tags', attributes: { name: 'Brûlée' } })
      expect(sent(writes()[1]).data.relationships).toEqual({ field_tags: { data: [{ type: 'taxonomy_term--tags', id: EGG }, { type: 'taxonomy_term--tags', id: NEW_TAG }] } })
    })

    it('keeps the matches of the last search when the next one fails', async () => {
      let failed = 0
      site({
        'GET /jsonapi/taxonomy_term/tags': (call) => {
          if (params(call).get('filter[name][value]') !== 'egg') return collection(tags.filter((tag) => tag.id === EGG))
          failed++
          return json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500)
        },
      })
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      const search = tagsWidget.find('input[role="combobox"]')
      const matches = () => tagsWidget.findAll('[role="option"]').map((option) => option.text()).filter((text) => !text.startsWith('Add '))
      await search.setValue('eg')
      await settle(() => expect(matches()).toEqual(['Egg']))
      await search.setValue('egg')
      await settle(() => expect(warned.filter((message) => message.startsWith('[druxt] DRUXT_E04009: field_tags'))).toHaveLength(1))
      expect(failed).toBeGreaterThan(0)
      expect(matches()).toEqual(['Egg'])
    })

    it('drops a search that answers after a match was picked, leaving the search box and its matches empty', async () => {
      // The search for "e" waits until the test lets it go. Any other answers at once.
      let release: (() => void) | undefined
      const eclair = term('taxonomy_term--tags', 'c0c0c0c0-0000-4000-8000-00000000000d', 'Eclair')
      site({
        'GET /jsonapi/taxonomy_term/tags': (call) => {
          const search = (params(call).get('filter[name][value]') || '').toLowerCase()
          if (search !== 'e') return collection(tags.filter((tag) => String(tag.attributes!.name).toLowerCase().includes(search)))
          return new Promise<Response>((resolve) => {
            release = () => resolve(collection([eclair]))
          })
        },
      })
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      const search = tagsWidget.find('input[role="combobox"]')
      await search.setValue('eg')
      await settle(() => expect(tagsWidget.findAll('[role="option"]').map((option) => option.text())).toEqual(['Egg', 'Add “eg”']))
      // A shorter search goes out, and a match of the last one is picked while it waits.
      await search.setValue('e')
      await settle(() => expect(release).toBeDefined())
      await tagsWidget.findAll('[role="option"]')[0]!.trigger('click')
      await settle(() => expect(tagsWidget.findAll('ul li span').map((item) => item.text())).toEqual(['Pastry', 'Egg']))
      release!()
      await settle()
      expect((search.element as HTMLInputElement).value).toBe('')
      expect(tagsWidget.findAll('[role="option"]')).toEqual([])
    })

    it('reads Drupal\'s 10 matches when the widget sets no match_limit, and every match for 0', async () => {
      const unlimited = { ...recipeForm, fields: recipeForm.fields.map((item) => (item.id === 'field_tags' ? { ...item, settings: { ...item.settings, display: { match_operator: 'CONTAINS', match_limit: 0 } } } : item)) } as Schema
      vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => unlimited)
      const wrapper = await mountRecipe()
      await widget(wrapper, 'field_media_image').find('input[role="combobox"]').setValue('photo')
      await widget(wrapper, 'field_tags').find('input[role="combobox"]').setValue('e')
      await settle(() => expect(widget(wrapper, 'field_tags').findAll('[role="option"]').length).toBeGreaterThan(0))
      const last = (type: string) => params(calls.filter((call) => call.url.includes(`/${type}?`)).at(-1)!).get('page[limit]')
      expect([last('media/image'), last('taxonomy_term/tags')]).toEqual(['11', '50'])
    })

    it('moves through the matches with the arrow keys, names the active one, and picks it with Enter', async () => {
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      const search = tagsWidget.find('input[role="combobox"]')
      await search.setValue('eg')
      await settle(() => expect(tagsWidget.findAll('[role="option"]')).toHaveLength(2))
      expect(search.attributes('aria-activedescendant')).toBeUndefined()
      await search.trigger('keydown', { key: 'ArrowDown' })
      await search.trigger('keydown', { key: 'ArrowDown' })
      const options = tagsWidget.findAll('[role="option"]')
      expect(search.attributes('aria-activedescendant')).toBe(options[1]!.attributes('id'))
      expect(options.map((option) => option.attributes('aria-selected'))).toEqual(['false', 'true'])
      await search.trigger('keydown', { key: 'ArrowUp' })
      expect(search.attributes('aria-activedescendant')).toBe(tagsWidget.findAll('[role="option"]')[0]!.attributes('id'))
      await search.trigger('keydown', { key: 'Enter' })
      await settle(() => expect(tagsWidget.findAll('ul li span').map((item) => item.text())).toEqual(['Pastry', 'Egg']))
    })

    it('makes a failed create the field\'s error, and does not save', async () => {
      site({ 'POST /jsonapi/taxonomy_term/tags': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      await tagsWidget.find('input[role="combobox"]').setValue('Caramel')
      await settle(() => expect(tagsWidget.find('[role="option"]').exists()).toBe(true))
      await tagsWidget.find('[role="option"]').trigger('click')
      await submit(wrapper)
      await settle(() => expect(tagsWidget.find('.druxt-form__error').text()).toBe('“Caramel” could not be created.'))
      expect(writes().map((call) => call.method)).toEqual(['POST'])
      expect(wrapper.find('.druxt-form__status').text()).toBe('Not saved')
    })

    it('keeps a new entry apart from one whose create failed, and creates both on the next save', async () => {
      let refuse = 'Second'
      const ids: Record<string, string> = { First: 'c0c0c0c0-0000-4000-8000-0000000000e1', Second: 'c0c0c0c0-0000-4000-8000-0000000000e2', Third: 'c0c0c0c0-0000-4000-8000-0000000000e3' }
      site({
        'POST /jsonapi/taxonomy_term/tags': (call) => {
          const name = String((sent(call).data.attributes as { name: string }).name)
          if (name === refuse) return json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403)
          return json({ data: { ...sent(call).data, id: ids[name] } }, 201)
        },
      })
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      const search = tagsWidget.find('input[role="combobox"]')
      const add = async (text: string) => {
        await search.setValue(text)
        await settle(() => expect(tagsWidget.findAll('[role="option"]').map((option) => option.text())).toContain(`Add “${text}”`))
        await tagsWidget.findAll('[role="option"]').find((option) => option.text() === `Add “${text}”`)!.trigger('click')
      }
      await add('First')
      await add('Second')
      // The first create succeeds and the second fails, so the form doesn't save.
      await submit(wrapper)
      await settle(() => expect(tagsWidget.find('.druxt-form__error').text()).toBe('“Second” could not be created.'))

      await add('Third')
      refuse = ''
      await submit(wrapper)
      await settle(() => expect(writes().map((call) => call.method)).toContain('PATCH'))
      const created = writes().filter((call) => call.method === 'POST').map((call) => (sent(call).data.attributes as { name: string }).name)
      expect(created).toEqual(['First', 'Second', 'Second', 'Third'])
      const saved = (sent(writes().at(-1)).data.relationships as { field_tags: { data: Array<{ id: string }> } }).field_tags.data.map((item) => item.id)
      expect(saved).toEqual([PASTRY, ids.First, ids.Second, ids.Third])
    })

    it('creates an entry added while an earlier one is being created, before the save', async () => {
      const ids: Record<string, string> = { First: 'c0c0c0c0-0000-4000-8000-0000000000e1', Second: 'c0c0c0c0-0000-4000-8000-0000000000e2' }
      let release: (() => void) | undefined
      site({
        'POST /jsonapi/taxonomy_term/tags': (call) => {
          const name = String((sent(call).data.attributes as { name: string }).name)
          const created = json({ data: { ...sent(call).data, id: ids[name] } }, 201)
          return name === 'First' ? new Promise<Response>((resolve) => { release = () => resolve(created) }) : created
        },
      })
      const wrapper = await mountRecipe()
      const tagsWidget = widget(wrapper, 'field_tags')
      const add = async (text: string) => {
        await tagsWidget.find('input[role="combobox"]').setValue(text)
        await settle(() => expect(tagsWidget.findAll('[role="option"]').map((option) => option.text())).toContain(`Add “${text}”`))
        await tagsWidget.findAll('[role="option"]').find((option) => option.text() === `Add “${text}”`)!.trigger('click')
      }
      await add('First')
      await submit(wrapper)
      await settle(() => expect(release).toBeDefined())
      await add('Second')
      release!()
      await settle(() => expect(writes().map((call) => call.method)).toContain('PATCH'))
      expect(writes().map((call) => call.method)).toEqual(['POST', 'POST', 'PATCH'])
      const saved = (sent(writes().at(-1)).data.relationships as { field_tags: { data: Array<{ id: string }> } }).field_tags.data.map((item) => item.id)
      expect(saved).toEqual([PASTRY, ids.First, ids.Second])
    })

    it('opens no draft and creates no other entry once a sign-out came during a create, and saves the entries on the next submit', async () => {
      const ids: Record<string, string> = { First: 'c0c0c0c0-0000-4000-8000-0000000000e1', Second: 'c0c0c0c0-0000-4000-8000-0000000000e2' }
      let release: (() => void) | undefined
      site({
        'POST /jsonapi/taxonomy_term/tags': (call) => {
          const name = String((sent(call).data.attributes as { name: string }).name)
          const created = json({ data: { ...sent(call).data, id: ids[name] } }, 201)
          return name === 'First' ? new Promise<Response>((resolve) => { release = () => resolve(created) }) : created
        },
        'POST /jsonapi/node/recipe': (call) => json({ data: { ...sent(call).data, id: RECIPE } }, 201),
      })
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--recipe' })]),
      }), { attachTo: document.body })
      await settle(() => expect(widget(wrapper, 'field_tags').find('input[role="combobox"]').exists()).toBe(true))
      await wrapper.find('input[name="title[0]"]').setValue('Flan')
      const tagsWidget = widget(wrapper, 'field_tags')
      const add = async (text: string) => {
        await tagsWidget.find('input[role="combobox"]').setValue(text)
        await settle(() => expect(tagsWidget.findAll('[role="option"]').map((option) => option.text())).toContain(`Add “${text}”`))
        await tagsWidget.findAll('[role="option"]').find((option) => option.text() === `Add “${text}”`)!.trigger('click')
      }
      await add('First')
      await add('Second')
      await submit(wrapper)
      await settle(() => expect(release).toBeDefined())
      useDruxtStore().clearCache({ drafts: true })
      release!()
      await settle(() => expect(wrapper.find('.druxt-form__status').text()).not.toBe('Saving…'))
      await settle()
      expect(Object.keys(useDruxtEditStore().drafts)).toEqual([])
      expect(writes()).toHaveLength(1)

      // The form keeps what is on screen, and the term already created.
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(3))
      expect(writes().map((call) => new URL(call.url).pathname)).toEqual(['/jsonapi/taxonomy_term/tags', '/jsonapi/taxonomy_term/tags', '/jsonapi/node/recipe'])
      const saved = (sent(writes().at(-1)).data.relationships as { field_tags: { data: Array<{ id: string }> } }).field_tags.data.map((item) => item.id)
      expect(saved).toEqual([ids.First, ids.Second])
    })

    it('picks media by name, with each one\'s thumbnail', async () => {
      const wrapper = await mountRecipe()
      const media = widget(wrapper, 'field_media_image')
      await settle(() => expect(media.find('ul li span').text()).toBe('Brûlée photo'))
      await media.find('button[aria-label="Remove Brûlée photo"]').trigger('click')
      await media.find('input[role="combobox"]').setValue('photo')
      await settle(() => expect(media.find('[role="option"]').text()).toBe('Brûlée photo'))
      expect(media.find('[role="option"] img').attributes('src')).toBe('https://drupal.test/sites/default/files/brulee.jpg')
      const read = calls.filter((call) => call.url.includes('/media/image?')).at(-1)!
      expect([params(read).get('filter[name][value]'), params(read).get('include')]).toEqual(['photo', 'thumbnail'])
      await media.find('[role="option"]').trigger('click')
      await settle(() => expect(media.find('ul li img').attributes('src')).toBe('https://drupal.test/sites/default/files/brulee.jpg'))
      expect(media.find('ul li span').text()).toBe('Brûlée photo')
    })
  })

  it('shows media results as small thumbnails, and never offers to create a media item from typed text', async () => {
    const media = { ...recipeForm, fields: recipeForm.fields.map((item) => (item.id === 'field_media_image' ? { ...item, settings: { ...item.settings, config: { handler_settings: { target_bundles: { image: 'image' }, auto_create: true } } } } : item)) } as Schema
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => media)
    const wrapper = await mountRecipe()
    const picker = widget(wrapper, 'field_media_image')
    await settle(() => expect(picker.find('button[aria-label="Remove Brûlée photo"]').exists()).toBe(true))
    await picker.find('button[aria-label="Remove Brûlée photo"]').trigger('click')
    await picker.find('input[role="combobox"]').setValue('nothing like it')
    await settle()
    expect(picker.findAll('[role="option"]').map((option) => option.text())).toEqual([])
    await picker.find('input[role="combobox"]').setValue('photo')
    await settle(() => expect(picker.find('[role="option"] img').exists()).toBe(true))
    expect(picker.find('[role="option"] img').attributes()).toMatchObject({ width: '64', loading: 'lazy' })
  })

  it('checks an emptied formatted text and an emptied link as required fields too', async () => {
    const required = { ...recipeForm, fields: [...recipeForm.fields.map((item) => (item.id === 'field_tagline' ? { ...item, required: true } : item)), field('field_web', 'link_default', { required: true })] } as Schema
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => required)
    site({ [`GET /jsonapi/node/recipe/${RECIPE}`]: individual({ ...recipe, attributes: { ...recipe.attributes, field_web: { uri: 'https://example.com', title: 'Site' } } }) })
    const wrapper = await mountRecipe()
    await wrapper.find('input[name="field_tagline[0]"]').setValue('')
    await wrapper.find('input[name="field_web[0][uri]"]').setValue('')
    await submit(wrapper)
    await settle(() => expect(widget(wrapper, 'field_tagline').find('.druxt-form__error').text()).toBe('Tagline field is required.'))
    expect(widget(wrapper, 'field_web').find('.druxt-form__error').text()).toBe('Web field is required.')
    expect(writes()).toEqual([])
  })

  // A target's id is Drupal's own. A picker knows it as a choice, or as a term to create, only once it has it.
  it.each(INHERITED_KEYS)('labels a picked tag whose id is %s by its own name, and saves the form with it', async (name) => {
    site({
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual({ ...recipe, relationships: { ...recipe.relationships, field_tags: { data: [{ type: 'taxonomy_term--tags', id: name }] } } }),
      [`GET /jsonapi/taxonomy_term/tags/${name}`]: individual(term('taxonomy_term--tags', name, 'Named tag')),
    })
    const wrapper = await mountRecipe()
    const tagsWidget = widget(wrapper, 'field_tags')
    await settle(() => expect(tagsWidget.find('ul li span').text()).toBe('Named tag'))
    await wrapper.find('input[name="title[0]"]').setValue('Renamed')
    await submit(wrapper)
    await settle(() => expect(writes().map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([`PATCH /jsonapi/node/recipe/${RECIPE}`]))
    expect(sent(writes()[0]).data.attributes).toEqual({ title: 'Renamed' })
  })

  // A field's id is Drupal's own name. It can be one every object inherits a member for, such as `constructor`. The
  // form can hold no field under `__proto__` or `hasOwnProperty`, so it asks for neither.
  it.each(INHERITED_KEYS)('checks a required field named %s the entity has no value for, when the form shows it', async (name) => {
    const required = { ...recipeForm, fields: [...recipeForm.fields, field(name, 'string_textfield', { required: true, label: { text: 'Named', position: 'above' } })] } as Schema
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => required)
    const wrapper = await mountRecipe()
    const shown = !UNKEPT_KEYS.includes(name)
    expect(widget(wrapper, name).exists()).toBe(shown)
    await submit(wrapper)
    await settle()
    expect(wrapper.text().includes('Named field is required.')).toBe(shown)
    if (shown) expect(writes()).toEqual([])
  })

  describe('data keys', () => {
    const moderation = (wrapper: VueWrapper, index: number) => wrapper.findAll('[data-druxt-field="moderation_state"]')[index]!.findAll('option').map((option) => option.text())

    it('gives two forms in different moderation states their own transitions', async () => {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--recipe', uuid: RECIPE }), h(DruxtEntityFormComponent as Component, { type: 'node--recipe', uuid: PUBLISHED })]),
      }))
      await settle(() => expect(wrapper.findAll('[data-druxt-field="moderation_state"] select')).toHaveLength(2))
      await settle(() => expect([moderation(wrapper, 0), moderation(wrapper, 1)]).toEqual([['Draft', 'In review', 'Published'], ['Published', 'Draft', 'Archived']]))
    })

    it('loads a form\'s choices again when its uuid changes', async () => {
      const uuid = ref(RECIPE)
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--recipe', uuid: uuid.value })]) }))
      await settle(() => expect(moderation(wrapper, 0)).toEqual(['Draft', 'In review', 'Published']))
      uuid.value = PUBLISHED
      await settle(() => expect(moderation(wrapper, 0)).toEqual(['Published', 'Draft', 'Archived']))
    })

    it('lists the other bundle\'s candidates when a form\'s type changes under a field of the same id', async () => {
      const entity = ref({ type: 'node--recipe', uuid: RECIPE })
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, entity.value)]) }))
      const labels = () => widget(wrapper, 'field_category').findAll('label').map((label) => label.text())
      await settle(() => expect(labels()).toEqual(['N/A', 'Desserts', 'Main courses']))
      entity.value = { type: 'node--article', uuid: ARTICLE }
      await settle(() => expect(labels()).toEqual(['N/A', 'Pastry', 'Egg']))
    })

    it('lists a select\'s candidates again when its targets change, and drops an answer for the targets before', async () => {
      const terms = (type: string, name: string) => json({ data: [term(`taxonomy_term--${type}`, `c0c0c0c0-0000-4000-8000-0000000000${type.length}`, name)] })
      let release: ((response: Response) => void) | undefined
      site({
        'GET /jsonapi/taxonomy_term/cuisine': () => new Promise<Response>((resolve) => { release = resolve }),
        'GET /jsonapi/taxonomy_term/recipe_category': () => terms('recipe_category', 'Desserts'),
      })
      const select = (bundle: string) => ({ ...field('field_cuisine', 'options_select', {}, reference('taxonomy_term', [bundle])), config: recipeForm.config })
      const schema = ref(select('cuisine'))
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: schema.value, relationship: true, modelValue: { data: null } })]) }))
      const options = () => wrapper.findAll('option').map((option) => option.text())
      await settle(() => expect(wrapper.find('select').exists()).toBe(true))
      await wrapper.find('select').trigger('focus')
      await settle(() => expect(release).toBeDefined())
      schema.value = select('recipe_category')
      await settle()
      await wrapper.find('select').trigger('focus')
      await settle(() => expect(options()).toEqual(['- None -', 'Desserts']))
      release!(terms('cuisine', 'French'))
      await settle()
      expect(options()).toEqual(['- None -', 'Desserts'])
    })

    it('gives two bundles\' fields of one id their own candidates', async () => {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--recipe', uuid: RECIPE }), h(DruxtEntityFormComponent as Component, { type: 'node--article', uuid: ARTICLE })]),
      }))
      const labels = (index: number) => wrapper.findAll('[data-druxt-field="field_category"]')[index]?.findAll('label').map((label) => label.text())
      await settle(() => expect([labels(0), labels(1)]).toEqual([['N/A', 'Desserts', 'Main courses'], ['N/A', 'Pastry', 'Egg']]))
    })
  })

  describe('fallbacks', () => {
    it('renders a 2.1.0 widget as the JSON textarea, and notes it in development', async () => {
      const wrapper = await mountRecipe()
      expect(widget(wrapper, 'field_file').find('textarea').exists()).toBe(true)
      const notes = ((useNuxtApp().$druxtDevtools as { channel: { snapshot: () => { modules: Array<{ component: string, notes: Array<{ kind: string, title: string }> }> } } }).channel.snapshot().modules)
        .flatMap((m) => m.notes)
      expect(notes.find((note) => note.kind === 'widget-fallback:field_file')?.title).toBe('field_file uses the file_generic widget, which renders the JSON textarea until Druxt 2.1.0.')
      // Layout Builder's widget renders nothing, and a component with no widget and no field is skipped, both noted.
      expect(widget(wrapper, 'layout_builder__layout').exists()).toBe(false)
      expect(notes.map((note) => note.kind)).toEqual(expect.arrayContaining(['widget-fallback:layout_builder__layout', 'form-component-skipped:url_redirects']))
      expect(warned.map((message) => message.slice(0, 20))).toEqual(expect.arrayContaining(['[druxt] DRUXT_E04005', '[druxt] DRUXT_E04006']))
    })
  })

  // A value no listed choice holds, such as a reference whose candidates are not read yet, keeps its own button.
  it.each([['several values', true, false], ['a required value', false, true]])('labels the button of a value no choice holds, for %s', async (_kind, multiple, required) => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', renderChoices({
        kind: 'buttons',
        id: 'edit-field-category',
        label: 'Category',
        multiple,
        required,
        selected: [MAINS_CATEGORY],
        choices: [],
        selectedLabel: (_value, render) => render({ label: 'Main courses' }),
        onChange: () => {},
      }) as never),
    }))
    const input = wrapper.find('input')
    const label = wrapper.find('label')
    expect(label.text()).toBe('Main courses')
    expect(label.attributes('for')).toBe(input.attributes('id'))
  })

  describe('a reference\'s JSON textarea', () => {
    it('reads the linkage typed for an empty reference as JSON, and leaves text that is not JSON unsent', async () => {
      const FILE = 'c0c0c0c0-0000-4000-8000-0000000000f1'
      const wrapper = await mountRecipe()
      const area = widget(wrapper, 'field_file').find('textarea')
      expect((area.element as HTMLTextAreaElement).value).toBe('')
      await area.setValue('{"type": "file--')
      await area.setValue(`{"type": "file--file", "id": "${FILE}"}`)
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.relationships).toEqual({ field_file: { data: { type: 'file--file', id: FILE } } })
    })

    it('sends no JSON scalar typed for an empty reference, with the textarea emptied after it', async () => {
      const wrapper = await mountRecipe()
      const area = widget(wrapper, 'field_file').find('textarea')
      // A number, a boolean and a string are JSON, and none is linkage.
      for (const scalar of ['5', 'true', '"a"']) await area.setValue(scalar)
      await area.setValue('')
      // Another field's change, so the form has something to send.
      await wrapper.find('input[name="field_phone[0]"]').setValue('+61 2 0000 0000')
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.relationships).toEqual({})
    })
  })

  describe('saving', () => {
    it('sends one attribute for a one-field change', async () => {
      const wrapper = await mountRecipe()
      await wrapper.find('input[name="field_phone[0]"]').setValue('+61 2 0000 0000')
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(1))
      const { data } = sent(writes()[0])
      expect(data.attributes).toEqual({ field_phone: '+61 2 0000 0000' })
      expect(data.relationships).toEqual({})
    })

    it('sends an emptied field as null, so Drupal validates it', async () => {
      const wrapper = await mountRecipe()
      await wrapper.find('input[name="field_email[0]"]').setValue('')
      await widget(wrapper, 'field_difficulty').find('select').setValue('')
      await submit(wrapper)
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.attributes).toEqual({ field_email: null, field_difficulty: null })
    })

    it('checks required fields itself, naming each one, and sends nothing', async () => {
      const wrapper = await mountRecipe()
      await wrapper.find('input[name="title[0]"]').setValue('')
      await submit(wrapper)
      await settle(() => expect(widget(wrapper, 'title').find('.druxt-form__error').text()).toBe('Title field is required.'))
      expect(wrapper.find('input[name="title[0]"]').attributes('aria-invalid')).toBe('true')
      expect(wrapper.find('.druxt-form__status').text()).toBe('Not saved')
      expect(writes()).toEqual([])
    })
  })
})
