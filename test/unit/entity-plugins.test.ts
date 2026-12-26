import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import umami from '../fixtures/field-plugins/umami.json'
import core from '../fixtures/field-plugins/drupal-core.json'
import { DRUXT_FORMATTERS, DRUXT_WIDGETS, widgetKindOf } from '../../packages/entity/src/runtime/field-plugins'
import type { DruxtPluginCoverage } from '../../packages/entity/src/runtime/field-plugins'
import { kindOf } from '../../packages/entity/src/runtime/field'

// The coverage matrix: every formatter and widget Drupal core ships, from the examples backend's core, and every one
// the Umami acceptance site lists, from its Drush listing, maps to a kind with a default, or to a documented fallback.

const lower = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`

/**
 * The README's rows for a matrix, as cells: the plugin, its kind, what renders, and the release its default arrives in.
 *
 * @param table - The matrix.
 */
const pluginRows = (table: Record<string, DruxtPluginCoverage>): string[][] => Object.entries(table).map(([id, row]) => {
  const to = row.fallback === 'json' ? 'the JSON textarea' : row.fallback === 'nothing' ? 'nothing' : `\`${row.fallback}\``
  const output = row.support === 'fallback' ? `Falls back to ${to}: ${lower(row.output)}` : row.support === 'contrib' ? `Contrib: ${lower(row.output)}` : row.output
  return [`\`${id}\``, row.kind, output, row.release]
})

/**
 * The rows of the README's table under a heading, as cells, whatever the column padding.
 *
 * @param readme - The README.
 * @param heading - The plugin column's heading.
 */
const readmeRows = (readme: string, heading: string): string[][] => {
  const lines = readme.split('\n')
  const start = lines.findIndex((line) => new RegExp(`^\\|\\s*${heading}\\s*\\|\\s*Kind\\s*\\|`).test(line))
  const rows: string[][] = []
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break
    rows.push(line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim()))
  }
  return rows
}

type Listing = Record<string, { provider: string }>
const ids = (kind: 'formatters' | 'widgets') => [...new Set([...Object.keys(core[kind]), ...Object.keys(umami[kind])])].sort()
// Drupal core's providers: `core` itself and every module the core listing names. Any other provider is contrib.
const CORE_PROVIDERS = new Set(['core', ...[...Object.values(core.formatters as Listing), ...Object.values(core.widgets as Listing)].map((plugin) => plugin.provider)])
/** Whether a plugin is core's, by the provider a fixture gives it. */
const isCore = (kind: 'formatters' | 'widgets', id: string) => CORE_PROVIDERS.has(((umami[kind] as Listing)[id] ?? (core[kind] as Listing)[id])!.provider)

// What the Standard profile and Umami need to render and edit with no site code: each is a default in 2.0.0.
const VIEW_2_0 = ['string', 'basic_string', 'text_default', 'text_trimmed', 'text_summary_or_trimmed', 'number_integer', 'number_decimal', 'number_unformatted', 'boolean', 'list_default', 'list_key', 'email_mailto', 'link', 'datetime_default', 'datetime_plain', 'datetime_custom', 'daterange_default', 'timestamp', 'timestamp_ago', 'datetime_time_ago', 'entity_reference_label', 'entity_reference_entity_view', 'image', 'file_default', 'file_url_plain', 'media_thumbnail', 'language', 'author']
const FORM_2_0 = ['string_textfield', 'string_textarea', 'text_textfield', 'text_textarea', 'text_textarea_with_summary', 'number', 'boolean_checkbox', 'options_select', 'options_buttons', 'email_default', 'uri', 'telephone_default', 'link_default', 'datetime_default', 'datetime_timestamp', 'daterange_default', 'language_select', 'path', 'moderation_state_default', 'entity_reference_autocomplete', 'entity_reference_autocomplete_tags', 'media_library_widget', 'oembed_textfield']

const checkRow = (id: string, row: DruxtPluginCoverage | undefined, core: boolean, table: Record<string, DruxtPluginCoverage>, terminal: string[]) => {
  if (!core) {
    // A contrib plugin is marked contrib when listed, and never fails the matrix.
    if (row) expect(row.support, id).toBe('contrib')
    return
  }
  expect(row, `${id} has no default and no documented fallback`).toBeDefined()
  if (row!.support === 'default') {
    expect(row!.release, id).toBe('2.0.0')
    expect(row!.fallback, id).toBeUndefined()
  } else {
    expect(row!.support, id).toBe('fallback')
    expect(row!.release, id).toBe('2.1.0')
    // A fallback names a plugin with a default of its own, or one of the terminal outputs.
    const target = row!.fallback!
    expect(terminal.includes(target) || table[target]?.support === 'default', `${id} falls back to ${target}`).toBe(true)
  }
}

describe('the out-of-the-box coverage matrix', () => {
  it('pins the fixtures to the Drupal versions they were generated from', () => {
    expect(umami.drupal).toMatch(/^11\./)
    expect(core.drupal).toMatch(/^11\./)
    expect(Object.keys(umami.formatters)).toHaveLength(47)
    expect(Object.keys(umami.widgets)).toHaveLength(26)
  })

  it.each(ids('formatters'))('formatter %s has a default or a documented fallback', (id) => {
    const row = DRUXT_FORMATTERS[id]
    checkRow(id, row, isCore('formatters', id), DRUXT_FORMATTERS, ['nothing'])
    // The runtime renders it as the matrix says.
    if (row) expect(kindOf({ type: id }), id).toBe(row.kind)
    if (row?.support === 'default') expect(row.kind, id).not.toBe('unknown')
  })

  it.each(ids('widgets'))('widget %s has a default or a documented fallback', (id) => {
    const row = DRUXT_WIDGETS[id]
    checkRow(id, row, isCore('widgets', id), DRUXT_WIDGETS, ['json', 'nothing'])
    if (row) expect(widgetKindOf(kindOf({ type: id }), false, id), id).toBe(row.kind)
    if (row?.support === 'default') expect(row.kind, id).not.toBe('json')
  })

  it('makes every plugin the Standard profile and Umami need a default in 2.0.0', () => {
    for (const id of VIEW_2_0) expect([id, DRUXT_FORMATTERS[id]?.support]).toEqual([id, 'default'])
    for (const id of FORM_2_0) expect([id, DRUXT_WIDGETS[id]?.support]).toEqual([id, 'default'])
  })

  it('lists no plugin that neither fixture names', () => {
    expect(Object.keys(DRUXT_FORMATTERS).filter((id) => !ids('formatters').includes(id))).toEqual([])
    expect(Object.keys(DRUXT_WIDGETS).filter((id) => !ids('widgets').includes(id))).toEqual([])
  })

  it('tells core from contrib by the provider', () => {
    expect([isCore('formatters', 'image'), isCore('formatters', 'cp_entity_reference_label'), isCore('widgets', 'oauth2_scope_reference')]).toEqual([true, false, false])
    expect(CORE_PROVIDERS.has('config_pages')).toBe(false)
  })

  it('fails a plugin with neither a default nor a fallback', () => {
    expect(() => checkRow('made_up_formatter', undefined, true, DRUXT_FORMATTERS, ['nothing'])).toThrow(/has no default/)
    expect(() => checkRow('made_up_formatter', { kind: 'string', support: 'fallback', release: '2.1.0', output: '', fallback: 'made_up' }, true, DRUXT_FORMATTERS, ['nothing'])).toThrow(/falls back to made_up/)
  })

  it('renders as the entity README\'s table, one row per plugin', () => {
    const readme = readFileSync(new URL('../../packages/entity/README.md', import.meta.url), 'utf8')
    expect(readmeRows(readme, 'Formatter')).toEqual(pluginRows(DRUXT_FORMATTERS))
    expect(readmeRows(readme, 'Widget')).toEqual(pluginRows(DRUXT_WIDGETS))
  })
})
