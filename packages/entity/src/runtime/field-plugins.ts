import type { DruxtFieldKind } from './field'

/** The kind of control a form widget renders, and its `druxt-form__widget--<kind>` class. */
export type DruxtWidgetKind =
  | 'autocomplete'
  | 'buttons'
  | 'checkbox'
  | 'daterange'
  | 'datetime'
  | 'email'
  | 'json'
  | 'language'
  | 'link'
  | 'media'
  | 'moderation'
  | 'none'
  | 'number'
  | 'path'
  | 'reference'
  | 'select'
  | 'string'
  | 'telephone'
  | 'text'
  | 'url'

/**
 * How Druxt renders one of Drupal's formatter or widget plugins out of the box.
 *
 * It gives the kind of output or control. It also says whether that is the plugin's own default, a documented
 * fallback until a later release, or a contrib plugin.
 */
export interface DruxtPluginCoverage<K extends string = string> {
  /** The kind of output or control. */
  kind: K
  /**
   * How the plugin is supported.
   *
   * - `default`: Druxt renders the plugin itself.
   * - `fallback`: it renders as `fallback` names, until `release`.
   * - `contrib`: a contributed module's plugin. It renders by its kind and is not tracked here.
   */
  support: 'default' | 'fallback' | 'contrib'
  /** The release the plugin's own default arrives in. */
  release: '2.0.0' | '2.1.0'
  /** What Druxt renders, in a few words. */
  output: string
  /** For a fallback: the plugin it renders as, or `nothing`. */
  fallback?: string
}

/**
 * The out-of-the-box coverage of Drupal core's field formatters, by plugin id.
 *
 * It lists every formatter core ships, and the contrib ones Druxt's acceptance sites use. The README's "What renders
 * and edits out of the box" table lists it.
 */
export const DRUXT_FORMATTERS: Readonly<Record<string, DruxtPluginCoverage<DruxtFieldKind>>> = {
  author: { kind: 'reference_label', support: 'default', release: '2.0.0', output: 'The user\'s name, linked to the user' },
  basic_string: { kind: 'string', support: 'default', release: '2.0.0', output: 'Plain text, its line breaks kept' },
  boolean: { kind: 'boolean', support: 'default', release: '2.0.0', output: 'The format\'s on or off label' },
  comment_default: { kind: 'none', support: 'fallback', release: '2.1.0', output: 'Nothing', fallback: 'nothing' },
  comment_permalink: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The subject as text', fallback: 'string' },
  comment_username: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The name as text', fallback: 'string' },
  content_moderation_state: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The state\'s machine name as text', fallback: 'string' },
  cp_entity_reference_label: { kind: 'reference_label', support: 'contrib', release: '2.0.0', output: 'A reference label' },
  daterange_custom: { kind: 'datetime', support: 'default', release: '2.0.0', output: 'Both dates in the custom format' },
  daterange_default: { kind: 'datetime', support: 'default', release: '2.0.0', output: 'Both dates in the display\'s date format' },
  daterange_plain: { kind: 'datetime', support: 'default', release: '2.0.0', output: 'Both dates as ISO 8601' },
  datetime_custom: { kind: 'datetime', support: 'default', release: '2.0.0', output: '`<time>` in the custom format' },
  datetime_default: { kind: 'datetime', support: 'default', release: '2.0.0', output: '`<time>` in the display\'s date format' },
  datetime_plain: { kind: 'datetime', support: 'default', release: '2.0.0', output: '`<time>` as ISO 8601' },
  datetime_time_ago: { kind: 'datetime', support: 'default', release: '2.0.0', output: '`<time>` with plain relative text' },
  email_mailto: { kind: 'email', support: 'default', release: '2.0.0', output: 'A `mailto:` link' },
  entity_reference_entity_id: { kind: 'reference_id', support: 'default', release: '2.0.0', output: 'The target\'s id' },
  entity_reference_entity_view: { kind: 'reference', support: 'default', release: '2.0.0', output: 'The target in its view mode' },
  entity_reference_label: { kind: 'reference_label', support: 'default', release: '2.0.0', output: 'The target\'s label, linked' },
  entity_reference_rss_category: { kind: 'none', support: 'fallback', release: '2.1.0', output: 'Nothing: feed only', fallback: 'nothing' },
  file_audio: { kind: 'file', support: 'fallback', release: '2.1.0', output: 'A link to the file', fallback: 'file_default' },
  file_default: { kind: 'file', support: 'default', release: '2.0.0', output: 'A link to the file' },
  file_extension: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The value as text', fallback: 'string' },
  file_filemime: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The value as text', fallback: 'string' },
  file_link: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The value as text', fallback: 'string' },
  file_rss_enclosure: { kind: 'none', support: 'fallback', release: '2.1.0', output: 'Nothing: feed only', fallback: 'nothing' },
  file_size: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The value as text', fallback: 'string' },
  file_table: { kind: 'file', support: 'default', release: '2.0.0', output: 'A table of files and sizes' },
  file_uri: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The URI as text', fallback: 'string' },
  file_url_plain: { kind: 'file', support: 'default', release: '2.0.0', output: 'The file\'s URL as text' },
  file_video: { kind: 'file', support: 'fallback', release: '2.1.0', output: 'A link to the file', fallback: 'file_default' },
  image: { kind: 'image', support: 'default', release: '2.0.0', output: 'The original file as an image' },
  image_url: { kind: 'image', support: 'fallback', release: '2.1.0', output: 'The original file as an image', fallback: 'image' },
  language: { kind: 'string', support: 'default', release: '2.0.0', output: 'The language\'s name' },
  link: { kind: 'link', support: 'default', release: '2.0.0', output: 'A link' },
  link_separate: { kind: 'link', support: 'default', release: '2.0.0', output: 'The title, then the URL as a link' },
  list_default: { kind: 'list', support: 'default', release: '2.0.0', output: 'The allowed value\'s label' },
  list_key: { kind: 'list', support: 'default', release: '2.0.0', output: 'The stored key' },
  media_thumbnail: { kind: 'image', support: 'default', release: '2.0.0', output: 'The media\'s thumbnail as an image' },
  number_decimal: { kind: 'number', support: 'default', release: '2.0.0', output: 'The number, with its scale and separators' },
  number_integer: { kind: 'number', support: 'default', release: '2.0.0', output: 'The number, with its separators' },
  number_unformatted: { kind: 'number', support: 'default', release: '2.0.0', output: 'The number as stored' },
  oauth2_scope_reference_label: { kind: 'unknown', support: 'contrib', release: '2.0.0', output: 'The value as text' },
  oembed: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The URL as text', fallback: 'string' },
  responsive_image: { kind: 'image', support: 'fallback', release: '2.1.0', output: 'The original file as an image', fallback: 'image' },
  string: { kind: 'string', support: 'default', release: '2.0.0', output: 'Plain text, or a link to the entity' },
  telephone_link: { kind: 'telephone', support: 'default', release: '2.0.0', output: 'A `tel:` link' },
  text_default: { kind: 'text', support: 'default', release: '2.0.0', output: 'Drupal\'s filtered HTML' },
  text_summary_or_trimmed: { kind: 'text', support: 'default', release: '2.0.0', output: 'The summary, or the HTML trimmed' },
  text_trimmed: { kind: 'text', support: 'default', release: '2.0.0', output: 'The HTML trimmed' },
  timestamp: { kind: 'datetime', support: 'default', release: '2.0.0', output: '`<time>` in the display\'s date format' },
  timestamp_ago: { kind: 'datetime', support: 'default', release: '2.0.0', output: '`<time>` with plain relative text' },
  uri_link: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The URI as text', fallback: 'string' },
  user_name: { kind: 'string', support: 'fallback', release: '2.1.0', output: 'The name as text', fallback: 'string' },
}

/**
 * The out-of-the-box coverage of Drupal core's field widgets, by plugin id.
 *
 * It lists every widget core ships, and the contrib ones Druxt's acceptance sites use. A fallback widget renders the
 * JSON textarea, and development notes it.
 */
export const DRUXT_WIDGETS: Readonly<Record<string, DruxtPluginCoverage<DruxtWidgetKind>>> = {
  boolean_checkbox: { kind: 'checkbox', support: 'default', release: '2.0.0', output: 'A checkbox' },
  comment_default: { kind: 'json', support: 'fallback', release: '2.1.0', output: 'The JSON textarea', fallback: 'json' },
  daterange_datelist: { kind: 'json', support: 'fallback', release: '2.1.0', output: 'The JSON textarea', fallback: 'json' },
  daterange_default: { kind: 'daterange', support: 'default', release: '2.0.0', output: 'A start and an end date input' },
  datetime_datelist: { kind: 'json', support: 'fallback', release: '2.1.0', output: 'The JSON textarea', fallback: 'json' },
  datetime_default: { kind: 'datetime', support: 'default', release: '2.0.0', output: 'A date or date and time input' },
  datetime_timestamp: { kind: 'datetime', support: 'default', release: '2.0.0', output: 'A date and time input' },
  email_default: { kind: 'email', support: 'default', release: '2.0.0', output: 'An email input' },
  entity_reference_autocomplete: { kind: 'autocomplete', support: 'default', release: '2.0.0', output: 'Removable labels and a search box' },
  entity_reference_autocomplete_tags: { kind: 'autocomplete', support: 'default', release: '2.0.0', output: 'Removable labels and a search box' },
  file_generic: { kind: 'json', support: 'fallback', release: '2.1.0', output: 'The JSON textarea', fallback: 'json' },
  image_image: { kind: 'json', support: 'fallback', release: '2.1.0', output: 'The JSON textarea', fallback: 'json' },
  language_select: { kind: 'language', support: 'default', release: '2.0.0', output: 'A select of the site\'s languages' },
  layout_builder_widget: { kind: 'none', support: 'fallback', release: '2.1.0', output: 'Nothing, with a development note', fallback: 'nothing' },
  link_default: { kind: 'link', support: 'default', release: '2.0.0', output: 'A URL input and a link text input' },
  media_library_widget: { kind: 'media', support: 'default', release: '2.0.0', output: 'Removable media with thumbnails and a search box' },
  moderation_state_default: { kind: 'moderation', support: 'default', release: '2.0.0', output: 'A select of the allowed transitions' },
  number: { kind: 'number', support: 'default', release: '2.0.0', output: 'A number input' },
  oauth2_scope_reference: { kind: 'json', support: 'contrib', release: '2.0.0', output: 'The JSON textarea' },
  oembed_textfield: { kind: 'string', support: 'default', release: '2.0.0', output: 'A URL text input' },
  options_buttons: { kind: 'buttons', support: 'default', release: '2.0.0', output: 'Radios, or checkboxes for several values' },
  options_select: { kind: 'select', support: 'default', release: '2.0.0', output: 'A select, multiple for several values' },
  path: { kind: 'path', support: 'default', release: '2.0.0', output: 'The alias in a text input' },
  string_textarea: { kind: 'string', support: 'default', release: '2.0.0', output: 'A textarea' },
  string_textfield: { kind: 'string', support: 'default', release: '2.0.0', output: 'A text input' },
  telephone_default: { kind: 'telephone', support: 'default', release: '2.0.0', output: 'A telephone input' },
  text_textarea: { kind: 'text', support: 'default', release: '2.0.0', output: 'A textarea, its format kept' },
  text_textarea_with_summary: { kind: 'text', support: 'default', release: '2.0.0', output: 'A summary textarea and a body textarea' },
  text_textfield: { kind: 'text', support: 'default', release: '2.0.0', output: 'A text input, its format kept' },
  uri: { kind: 'url', support: 'default', release: '2.0.0', output: 'A URL input' },
}

// The field kinds that still have a control under a widget Druxt does not know. The widget kind has the same name.
const CONTROL_KINDS = new Set<string>(['datetime', 'email', 'link', 'number', 'string', 'telephone', 'text'])

/**
 * Finds the kind of widget a form field has, for its `druxt-form__widget--<kind>` class and its control.
 *
 * A widget in the coverage matrix gets the matrix's kind, such as `select` for `options_select`. Any other widget
 * gets the first of these that fits:
 *
 * - `reference` for a relationship, which renders the target's own form.
 * - `checkbox` for a boolean.
 * - The field's kind when Druxt has a control for it, such as `string`.
 * - `json` for anything else.
 *
 * @param kind - The field's kind, from `kindOf()`.
 * @param relationship - Whether the field is a relationship.
 * @param widget - The widget's plugin id, such as `options_select`.
 * @returns The widget's kind.
 *
 * @example @lang js
 * widgetKindOf('boolean', false) // 'checkbox'
 * widgetKindOf('unknown', true, 'entity_reference_autocomplete') // 'autocomplete'
 */
export function widgetKindOf(kind: DruxtFieldKind, relationship?: boolean, widget?: string | null): DruxtWidgetKind {
  if (widget && Object.hasOwn(DRUXT_WIDGETS, widget)) return DRUXT_WIDGETS[widget]!.kind
  if (relationship) return 'reference'
  if (kind === 'boolean') return 'checkbox'
  return CONTROL_KINDS.has(kind) ? kind as DruxtWidgetKind : 'json'
}
