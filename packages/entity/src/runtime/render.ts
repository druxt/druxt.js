import { defineComponent, h, isVNode, provide, resolveDynamicComponent } from 'vue'
import type { Component, VNode, VNodeChild } from 'vue'
import { druxtClassNames } from '@druxt/core/classes'
import { resolveFileUrlsInHtml } from '@druxt/core/files'
import { filterFieldMarkup } from '@druxt/core/markup'
import type { DruxtClassContext } from '@druxt/core/classes'
import { DRUXT_QUIET } from '@druxt/core/runtime'
import type { DruxtFieldSchema } from '@druxt/schema/types'
import type { DruxtEntityModel } from './types'
import type { DruxtFieldKind } from './field'
import { dateOutput, textKey } from './date-output'
import type { DateOutput } from './date-output'
import { labelFields } from './utils/include'
import { widgetKindOf } from './field-plugins'
import type { DruxtWidgetKind } from './field-plugins'
import { linkTarget } from './link'
import { booleanLabel, decodeEntities, DEFAULT_TRIM_LENGTH, entityLabel, entityPath, formatNumber, formatSize, isDateOnly, languageName, listLabel, localPath, numberAffixes, splitOffset, stripTags, toDrupalDate, toNumber, trimHtml, trimText } from './utils/items'

/** A relationship's item, as `itemsFor()` maps it. */
export interface DruxtFieldRelationshipItem {
  type: string
  uuid: string
  mode: string
  meta?: Record<string, unknown>
}

/** What `renderItem()` takes besides the kind and the item. */
export interface RenderItemOptions {
  /** The field's schema, with the display's `config`. */
  schema: DruxtFieldSchema
  /** `view` or `form`. */
  schemaType: string
  /** The language for formatted text, such as a date. The URL's language when not set. */
  langcode?: string
  /** The URL's language. Nested modules use it. */
  lang?: string
  /**
   * The URL prefix the site serves the URL's language at, such as `spanish` for `es`. Links on the site go under it.
   * `lang` is used when it is not set.
   */
  prefix?: string
  /**
   * Maps a Drupal file's URL to where it points from the site, as `resolveFileUrl()` from `@druxt/core/files` does.
   * The URL is used as Drupal gives it when this is not set.
   */
  fileUrl?: (url: string) => string
  /** The site's rule for a link: a Drupal file, or a URL on one of the site's hosts. `useDruxtSiteLink()` gives it. */
  siteLink?: (url: string) => { to: string } | { href: string } | undefined
  /** Whether the field is a relationship. */
  relationship?: boolean
  /**
   * Whether the field's cardinality allows several values, even when it holds one. Each item then gets
   * `druxt-field__item--multiple`.
   */
  multiple?: boolean
  /** Attributes for the item's element, such as the module's. A `class` joins the item's own. */
  attrs?: Record<string, unknown>
  /** The item's index in its field. */
  delta?: number
  /** The anchors that name the item, such as `fieldAnchors()` gives, for its element. A part inside it gets none. */
  anchors?: Record<string, string>
  /**
   * Gets Druxt's classes for an element of the item, after the site's policy and hooks, as `useDruxtClasses()` does.
   * The default output's classes are used when this is not set.
   */
  classNames?: (ctx: DruxtClassContext) => string[]
  /** Renders the item without its classes and attributes, for a list item that carries them. Text renders bare. */
  bare?: boolean
  /**
   * Wraps the item's output, such as in a list item.
   *
   * - An item that renders nothing is not wrapped.
   * - An item a nested entity renders, such as a reference label, is wrapped inside that entity. So a denied entity
   *   leaves nothing.
   * - A `reference` item's entity renders its own display. So a `wrap` of your own wraps it whatever it renders.
   *   `renderItem()` and `renderListItem()` instead give that entity the item's element as its own.
   */
  wrap?: (child: VNodeChild) => VNodeChild
  /** The id of a form item's control, for its label. */
  id?: string
  /** The name of a form item's control: the field id and the delta, as in `title[0]`. A part's name adds its key. */
  name?: string
  /**
   * A text item's HTML as the entity renders it, with its headings given ids. It is used in place of the item's
   * `processed` value. With `undefined`, the item renders as its formatter does.
   */
  markup?: string
  /** The field's label, for a form item whose control has parts of its own, such as a body beside its summary. */
  label?: string
  /** A form item's choices: the site's languages, or the states a workflow allows. */
  choices?: DruxtChoice[]
  /** Called with a form item's new value. */
  onInput?: (value: unknown) => void
  /**
   * The ids of the elements that describe a form item's control: its widget's description and error, space
   * separated.
   */
  describedBy?: string
  /** Whether a form item's field has an error. Its control is then marked `aria-invalid`. */
  invalid?: boolean
  /** Whether a form item's control is required. */
  required?: boolean
  /** The component a link on the site renders with, such as `NuxtLink`. Without it, the link is an `<a>`. */
  link?: Component
  /** The label of a language the store holds, or `undefined`. */
  language?: (langcode: string) => string | undefined
  /** The entity the field belongs to, for `link_to_entity` and an image linked to its content. */
  entity?: { type?: string, attributes?: Record<string, unknown> }
  /** The site's named date formats, as PHP patterns by id. A format missing from it falls back to an `Intl` style. */
  dateFormats?: Record<string, string>
  /**
   * The time "time ago" text is measured from, in milliseconds. It is the server's, so hydration gives the same
   * text.
   */
  now?: number
  /**
   * Text the server computed for a value, by `textKey()`: a date's output and a language's name.
   *
   * These depend on the store and on `Intl` data. So the browser renders the server's text when it hydrates.
   */
  texts?: Record<string, unknown>
}

/** The options with the item's classes worked out, as each kind's function receives them. */
interface Resolved extends RenderItemOptions {
  /** The attributes less `class`. */
  attrs: Record<string, unknown>
  /** The site's `class`, then the item's own. */
  classes: unknown[]
  /** Whether a nested entity renders the output, and so wraps it. Every copy of the options shares it. */
  nested: { deferred: boolean }
}

/** The inline style a visually hidden label hides itself with, as Drupal's `visually-hidden` class does. */
export const VISUALLY_HIDDEN = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap'

type Item = Record<string, unknown>
type Render = (item: unknown, options: Resolved) => VNodeChild

const display = (options: RenderItemOptions): Record<string, unknown> => options.schema.settings?.display || {}
/** Druxt's classes for the item, or a part inside it, through the options' resolver. */
const classesOf = (kind: DruxtFieldKind | undefined, options: RenderItemOptions, part?: Pick<DruxtClassContext, 'part' | 'variant'>): string[] =>
  (options.classNames || druxtClassNames)({ element: 'item', field: options.schema.id, formatter: options.schema.type || undefined, kind, multiple: !!options.multiple, delta: options.delta, ...part })
/** A part's class attribute. It is absent when the policy leaves the part no class. */
const partClass = (options: RenderItemOptions, part: DruxtClassContext['part'], variant?: string): { class?: string[] } => {
  const names = classesOf(undefined, options, { part, variant })
  return names.length ? { class: names } : {}
}
const isObject = (item: unknown): item is Item => typeof item === 'object' && item !== null && !Array.isArray(item)
const text = (item: unknown): string => isObject(item) ? String(item.value ?? '') : String(item ?? '')
// Resolved by name when rendered, so a site's own component of that name renders in its place.
const component = (name: string) => resolveDynamicComponent(name) as Component
/** The item element's attributes: the site's, the extra ones, the classes and the anchors, none when bare. */
const own = (options: Resolved, extra: Record<string, unknown> = {}) => ({ ...options.attrs, ...extra, ...(options.classes.length ? { class: options.classes } : {}), ...options.anchors })
/** Text in a `<span>` with the item's classes, or the text alone when bare. */
const span = (options: Resolved, children: VNodeChild): VNodeChild => options.bare ? children : h('span', own(options), children as string)
/** Text in a `<div>` with the item's classes, or the text alone when bare. */
const block = (options: Resolved, children: VNodeChild): VNodeChild => options.bare ? children : h('div', own(options), children as string)

// The bare HTML outputs. The wrapper of one takes the HTML itself, and does not nest a `<div>`.
const htmlNodes = new WeakSet<VNode>()
/** Filtered HTML in a `<div>` with the item's classes. When bare, its wrapper element takes the HTML. */
const html = (options: Resolved, value: string): VNode => {
  const node = h('div', own(options, { innerHTML: value }))
  if (options.bare) htmlNodes.add(node)
  return node
}
// The element each function from `wrapIn()` wraps with. An entity that renders the element as its own reads it.
const wrapElements = new WeakMap<object, { tag: string, attrs: Record<string, unknown> }>()
/**
 * Makes a function that wraps an item's output in an element with the item's attributes. The element takes bare HTML
 * as its own.
 */
const wrapIn = (tag: string, attrs: Record<string, unknown>) => {
  const wrap = (child: VNodeChild): VNode =>
    isVNode(child) && htmlNodes.has(child) ? h(tag, { ...attrs, innerHTML: child.props?.innerHTML }) : h(tag, attrs, [child])
  wrapElements.set(wrap, { tag, attrs })
  return wrap
}

/** A link on the site or elsewhere, or a span when it points nowhere. */
const anchor = (options: Resolved, target: ReturnType<typeof linkTarget>, label: VNodeChild, extra: Record<string, unknown> = {}): VNodeChild => {
  if (!target) return span(options, label)
  if ('href' in target) return h('a', own(options, { ...extra, href: target.href }), label as string)
  return options.link
    ? h(options.link, own(options, { ...extra, to: target.to }), () => label)
    : h('a', own(options, { ...extra, href: target.to }), label as string)
}

/** Text with its line breaks as `<br>` elements. The text is in text nodes, never HTML. */
const lines = (value: string): VNodeChild[] => value.split(/\r\n|\r|\n/).flatMap((line, i) => (i ? [h('br'), line] : [line]))

/** A link to the field's entity, under the URL's language, when it has a path. */
const toEntity = (options: Resolved): ReturnType<typeof linkTarget> => {
  const path = entityPath(options.entity)
  return path ? { to: localPath(path, options.prefix ?? options.lang) } : undefined
}

/** The `rel` of a link: the formatter's, with `noopener` added for a link that opens a new window. */
const relOf = (settings: Record<string, unknown>): string | undefined => {
  const rel = [...String(settings.rel || '').split(/\s+/), ...(settings.target === '_blank' ? ['noopener'] : [])].filter(Boolean)
  return rel.length ? [...new Set(rel)].join(' ') : undefined
}

/** Whether an item's output is nothing. */
const isEmptyChild = (child: VNodeChild): boolean => child === undefined || child === null || typeof child === 'boolean' || child === ''
  || (Array.isArray(child) && child.every(isEmptyChild))

/** The output, wrapped when the options wrap it, or nothing for no output. */
const emit = (options: Resolved, child: VNodeChild): VNodeChild => {
  if (!options.wrap) return child
  return isEmptyChild(child) ? undefined : options.wrap(child)
}

/** A nested DruxtEntity for a relationship's item. Given a render function, it renders and wraps the output. */
const entity = (item: DruxtFieldRelationshipItem, options: Resolved, props: Record<string, unknown>, render?: (resource: DruxtEntityModel) => VNodeChild): VNode => {
  if (render) options.nested.deferred = true
  return h(component('DruxtEntity'), { type: item.type, uuid: item.uuid, langcode: options.lang, ...props }, render ? { default: ({ entity: resource }: { entity: DruxtEntityModel }) => emit(options, render(resource)) } : undefined)
}

/**
 * Makes the module inside it fail quietly. A denied or missing entity renders nothing, and in development it is
 * listed in the development tools.
 */
const DruxtFieldQuiet = defineComponent({
  name: 'DruxtFieldQuiet',
  setup(_props, { slots }) {
    provide(DRUXT_QUIET, true)
    return () => slots.default?.()
  },
})

/**
 * A nested DruxtEntity that renders quietly, so a denied or missing entity renders nothing.
 *
 * Given a render function, it renders and wraps the output. Else the entity renders its own display, with the props
 * given.
 */
const quietEntity = (item: DruxtFieldRelationshipItem, options: Resolved, render?: (resource: DruxtEntityModel) => VNodeChild, props: Record<string, unknown> = {}): VNode => {
  // Marked now, because the nested entity is created when the slot renders, after the item's output is returned.
  if (render) options.nested.deferred = true
  return h(DruxtFieldQuiet, null, { default: () => entity(item, options, props, render) })
}

const asRelationship = (item: unknown): DruxtFieldRelationshipItem | undefined => {
  const related = item as Partial<DruxtFieldRelationshipItem> | undefined
  return related?.type && related.uuid ? related as DruxtFieldRelationshipItem : undefined
}

/** Whether a style sets nothing: missing, blank, or an empty object or array. */
const isEmptyStyle = (style: unknown): boolean => style === undefined || style === null || (typeof style === 'string' && !style.trim())
  || (Array.isArray(style) && style.every(isEmptyStyle)) || (isObject(style) && !Object.keys(style).length)

// View: one function per kind.
const view: Record<DruxtFieldKind, Render> = {
  // Only `processed`, which Drupal has filtered, is rendered as HTML. A raw value is text.
  //
  // A file URL in the HTML, such as an editor's inline image, is resolved as an image field's is. The same pass runs
  // on the server and in the browser.
  text: (item, options) => {
    if (!isObject(item)) return span(options, String(item ?? ''))
    const type = options.schema.type
    const trimmed = type === 'text_trimmed' || type === 'text_summary_or_trimmed'
    const length = Number(display(options).trim_length) || DEFAULT_TRIM_LENGTH
    // The summary is raw, so it renders as text, with its tags removed and its entities decoded.
    if (type === 'text_summary_or_trimmed' && typeof item.summary === 'string' && item.summary.trim()) {
      return block(options, decodeEntities(stripTags(item.summary)))
    }
    if (typeof item.processed === 'string') {
      const markup = options.markup ?? (trimmed ? trimHtml(item.processed, length) : item.processed)
      return html(options, options.fileUrl ? resolveFileUrlsInHtml(markup, options.fileUrl) : markup)
    }
    const raw = text(item)
    return block(options, trimmed ? [...raw].slice(0, length).join('') : raw)
  },

  // `language` renders the language's name. `basic_string` keeps its line breaks. `link_to_entity` links the text to
  // the field's entity.
  string: (item, options) => {
    const type = options.schema.type
    const language = () => {
      const code = text(item)
      const carried = options.texts?.[textKey('language', code)]
      return typeof carried === 'string' ? carried : languageName(code, { native: !!display(options).native_language, label: options.language?.(code), lang: options.lang })
    }
    const value = type?.startsWith('language') ? language() : text(item)
    const children = type === 'basic_string' ? lines(value) : value
    const target = display(options).link_to_entity ? toEntity(options) : undefined
    return target ? anchor(options, target, children) : span(options, children)
  },

  // `number_integer` and `number_decimal` write the scale and the separators their settings give.
  number: (item, options) => {
    const { prefix, suffix } = numberAffixes(options.schema, item)
    const settings = display(options)
    const type = options.schema.type
    const scale = type === 'number_integer' ? 0 : settings.scale === undefined || settings.scale === '' ? undefined : Number(settings.scale)
    const value = type === 'number_integer' || type === 'number_decimal'
      ? formatNumber(text(item), { scale, decimalSeparator: settings.decimal_separator as string | undefined ?? '.', thousandSeparator: settings.thousand_separator as string | undefined ?? '' })
      : text(item)
    return span(options, `${prefix}${value}${suffix}`)
  },

  list: (item, options) => span(options, listLabel(options.schema, item)),

  boolean: (item, options) => span(options, booleanLabel(options.schema, item)),

  // The formatter's named or custom format, or "time ago" text measured from the server's time.
  //
  // A date range renders both ends, joined by the formatter's separator, or only the end its `from_to` setting names.
  datetime: (item, options) => {
    const settings = display(options)
    const locale = { lang: options.langcode || options.lang, timeZone: (settings.timezone_override || settings.timezone) as string | undefined || undefined }
    const time = (value: unknown, attrs: Record<string, unknown>) => {
      // The server's text is used when it sent one. So the browser renders what the server did, whatever its Intl
      // data.
      const carried = options.texts?.[textKey('date', value)] as DateOutput | undefined
      const { datetime, text: label, title } = carried || dateOutput(value, { schema: options.schema, settings, ...locale, dateFormats: options.dateFormats, now: options.now })
      return h('time', { ...attrs, datetime, ...(title ? { title } : {}) }, label)
    }
    if (isObject(item) && 'end_value' in item) {
      const fromTo = settings.from_to || 'both'
      if (fromTo === 'start_date') return time(item.value, own(options))
      if (fromTo === 'end_date') return time(item.end_value, own(options))
      if (item.value === item.end_value) return time(item.value, own(options))
      // An en dash when the formatter sets no separator.
      const separator = String(settings.separator ?? '\u2013')
      return span(options, [time(item.value, {}), ` ${separator} `, time(item.end_value, {})])
    }
    return time(isObject(item) ? item.value : item, own(options))
  },

  // - `trim_length` trims the text.
  // - `url_only` shows the URL, and `url_plain` writes it as text.
  // - `link_separate` writes the title, then the URL as the link.
  //
  // The link goes to `resolvable_uri` when Drupal sends one: the path it resolved for the link, which is its alias
  // under the language prefix. A menu link reads the same value, so a field and a menu link to one page agree.
  // Without it, the link goes to `uri`. An empty one is Drupal's answer for a link to no URL, so the item is text.
  link: (item, options) => {
    if (!isObject(item)) return undefined
    const settings = display(options)
    const target = linkTarget(typeof item.resolvable_uri === 'string' ? item.resolvable_uri : item.uri, options.prefix ?? options.lang, options.siteLink)
    const url = target ? ('href' in target ? target.href : target.to) : String(item.uri || '')
    const extra = { target: settings.target || undefined, rel: relOf(settings) }
    const title = typeof item.title === 'string' ? item.title : ''
    if (options.schema.type === 'link_separate') {
      const link = target ? anchor({ ...options, attrs: {}, anchors: undefined, classes: partClass(options, 'link-url').class || [] }, target, trimText(url, settings.trim_length), extra) : undefined
      return span(options, [
        ...(title ? [h('span', partClass(options, 'link-title'), trimText(title, settings.trim_length)), ' '] : []),
        link || url,
      ])
    }
    const label = trimText(settings.url_only || !title ? url : title, settings.trim_length)
    if (settings.url_only && settings.url_plain) return span(options, label)
    return anchor(options, target, label, extra)
  },

  // A link to the referenced entity's alias, under the URL's language. It goes through a nested DruxtEntity that
  // renders quietly, so a denied or missing entity renders nothing.
  //
  // It is nested even when the store holds the entity, which then costs no request. Whether the store holds it
  // differs between the server's render and the browser's hydration. A choice made on it would give the two a
  // different tree.
  reference_label: (item, options) => {
    const related = asRelationship(item)
    if (!related) return undefined
    const render = (resource?: { attributes?: Record<string, unknown> }) => {
      const label = entityLabel(resource) || related.uuid
      // The alias, else core's path, such as `/taxonomy/term/5`.
      const path = entityPath(resource)
      return display(options).link !== false && path ? anchor(options, { to: localPath(path, options.prefix ?? options.lang) }, label) : span(options, label)
    }
    // It asks only for what it renders. The referencing entity's request included that, so the store answers it.
    return quietEntity(related, options, render, { settings: { query: { fields: labelFields(related.type), include: [], schema: false, depth: 0 } } })
  },

  // The original file is rendered, because JSON:API exposes no image style without a backend module.
  //
  // - `image_link` links it to the field's entity (`content`) or to the file (`file`).
  // - `image_loading` sets its loading, which is lazy when not set.
  image: (item, options) => {
    const related = asRelationship(item)
    if (!options.relationship || !related) return view.unknown(item, options)
    const settings = display(options)
    const loading = (settings.image_loading as { attribute?: string } | undefined)?.attribute || 'lazy'
    const img = (file: DruxtFieldRelationshipItem, meta: Record<string, unknown>) => quietEntity(file, options, (resource) => {
      const url = (resource?.attributes?.uri as { url?: string } | undefined)?.url
      if (!url) return undefined
      const src = options.fileUrl ? options.fileUrl(url) : url
      // Drupal sends an empty title for an image with none, and an empty `title` attribute is left out. An empty alt
      // text is kept, as it marks a decorative image. An item with no alt text has no `alt` attribute, as in 1.x.
      const image = { src, alt: typeof meta.alt === 'string' ? meta.alt : undefined, title: meta.title || undefined, width: meta.width, height: meta.height, loading }
      const target = settings.image_link === 'file' ? { href: src } : settings.image_link === 'content' ? toEntity(options) : undefined
      return target ? anchor(options, target, h('img', image)) : h('img', own(options, image))
    })
    // `media_thumbnail` renders the media item's thumbnail. It goes through the media item, then its file.
    if (options.schema.type === 'media_thumbnail') {
      // The file's own nested entity wraps the output, so a media item with no thumbnail leaves nothing.
      options.nested.deferred = true
      const settings = { query: { fields: ['thumbnail'], include: ['thumbnail'], schema: false, depth: 0 } }
      return h(DruxtFieldQuiet, null, {
        default: () => h(component('DruxtEntity'), { type: related.type, uuid: related.uuid, langcode: options.lang, settings }, {
          default: ({ entity: media }: { entity: DruxtEntityModel }) => {
            const thumbnail = (media?.relationships?.thumbnail as { data?: { type?: string, id?: string, meta?: Record<string, unknown> } } | undefined)?.data
            return thumbnail?.type && thumbnail.id ? img({ type: thumbnail.type, uuid: thumbnail.id, mode: 'default' }, thumbnail.meta || {}) : undefined
          },
        }),
      })
    }
    // Rendered quietly, as a reference label is: a denied or missing file renders nothing.
    return img(related, related.meta || {})
  },

  // - `file_url_plain` writes the URL as text.
  // - `file_table` writes a table row with the size.
  // - The others write a link. Its text is the description when `use_description_as_link_text` allows it, else the
  //   file name.
  file: (item, options) => {
    const related = asRelationship(item)
    if (!options.relationship || !related) return view.unknown(item, options)
    const settings = display(options)
    // Rendered quietly, as a reference label is: a denied or missing file renders nothing.
    return quietEntity(related, options, (resource) => {
      const url = (resource?.attributes?.uri as { url?: string } | undefined)?.url
      if (!url) return undefined
      const href = options.fileUrl ? options.fileUrl(url) : url
      if (options.schema.type === 'file_url_plain') return span(options, href)
      const description = settings.use_description_as_link_text !== false ? related.meta?.description : undefined
      const label = String(description || resource?.attributes?.filename || href)
      if (options.schema.type === 'file_table') {
        return h('tr', own(options), [
          h('td', [h('a', { ...partClass(options, 'file'), href }, label)]),
          h('td', formatSize(resource?.attributes?.filesize) ?? ''),
        ])
      }
      return h('a', own(options, { href }), label)
    })
  },

  // The target's id, which JSON:API gives as the relationship's `drupal_internal__target_id`, else its UUID.
  reference_id: (item, options) => {
    const related = asRelationship(item)
    if (!related) return view.unknown(item, options)
    return span(options, String(related.meta?.drupal_internal__target_id ?? related.uuid))
  },

  email: (item, options) => {
    const value = text(item)
    return value ? h('a', own(options, { href: `mailto:${value}` }), value) : undefined
  },

  // A `tel:` link without spaces. Its text is the formatter's `title` when set.
  telephone: (item, options) => {
    const value = text(item)
    if (!value) return undefined
    return h('a', own(options, { href: `tel:${encodeURIComponent(value.replace(/\s+/g, ''))}` }), String(display(options).title || value))
  },

  reference: (item, options) => {
    const related = asRelationship(item)
    if (!related) return view.unknown(item, options)
    const props = own(options, { mode: related.mode })
    const element = options.wrap ? wrapElements.get(options.wrap) : undefined
    // Rendered quietly, as a reference label is: a denied or missing entity renders nothing, never a debug panel.
    if (!element) return quietEntity(related, options, undefined, props)
    // The entity renders its own display, so the item's element is the entity's, through its `wrapper`. An entity
    // that renders nothing then leaves no element.
    options.nested.deferred = true
    return quietEntity(related, options, undefined, { ...props, wrapper: { component: element.tag, propsData: element.attrs } })
  },

  // A formatter that renders nothing on a page, such as a feed's.
  none: () => undefined,

  // A relationship renders its entity. A scalar renders its text. An object renders its filtered `processed` HTML, or
  // its value as text.
  unknown: (item, options) => {
    if (options.relationship && asRelationship(item)) return view.reference(item, options)
    if (!isObject(item)) return item === undefined || item === null || Array.isArray(item) ? undefined : span(options, String(item))
    if (typeof item.processed === 'string') return html(options, item.processed)
    return item.value === undefined || item.value === null || typeof item.value === 'object' ? undefined : span(options, String(item.value))
  },
}

/** What a form control says about itself: what describes it, whether it is invalid and whether it is required. */
const described = (options: Resolved) => ({
  'aria-describedby': options.describedBy || undefined,
  'aria-invalid': options.invalid ? 'true' : undefined,
  'required': options.required || undefined,
  'aria-required': options.required ? 'true' : undefined,
})
/** A form control's attributes. */
const control = (options: Resolved, extra: Record<string, unknown>) => own(options, {
  id: options.id,
  name: options.name,
  placeholder: display(options).placeholder || undefined,
  ...described(options),
  ...extra,
})
const valueOf = (event: Event) => (event.target as HTMLInputElement).value
/** A part's name: the control's name with the part's key, as in `field_link[0][uri]`. */
const partName = (options: Resolved, key: string) => (options.name ? `${options.name}[${key}]` : undefined)
/** A label naming the value in a field that allows several, as Drupal names it: `URL (value 1)`. */
const named = (options: Resolved, text: string) => (options.multiple ? `${text} (value ${(options.delta ?? 0) + 1})` : text)

/**
 * Any other value, in a textarea.
 *
 * - Text is edited as text.
 * - An object or an array is edited as JSON. It is read when the textarea loses focus. Text that is not JSON leaves
 *   the value as it was.
 */
const json: Render = (item, options) => {
  const structured = isObject(item) || Array.isArray(item)
  return h('textarea', control(options, {
    rows: display(options).rows,
    value: structured ? JSON.stringify(item, null, '  ') : item ?? '',
    ...(structured
      ? {
          onChange: (event: Event) => {
            let value: unknown
            try {
              value = JSON.parse(valueOf(event))
            } catch {
              return
            }
            options.onInput?.(value)
          },
        }
      : { onInput: (event: Event) => options.onInput?.(valueOf(event)) }),
  }))
}

/** A text input of a type. Its value is the item's text. */
const input = (type: string): Render => (item, options) => h('input', control(options, {
  type,
  size: display(options).size,
  value: text(item),
  onInput: (event: Event) => options.onInput?.(valueOf(event)),
}))

/**
 * A date input, or a date and time input.
 *
 * A date only is `Y-m-d`. A date and time keeps its offset and gains seconds.
 */
const dateInput = (value: unknown, options: Resolved, attrs: Record<string, unknown>, write: (value: string | undefined) => void) => {
  const dateOnly = isDateOnly(options.schema, value)
  const { local, offset } = splitOffset(value)
  return h('input', {
    ...attrs,
    type: dateOnly ? 'date' : 'datetime-local',
    value: dateOnly ? local.slice(0, 10) : local,
    ...(dateOnly ? {} : { step: 1 }),
    onInput: (event: Event) => write(toDrupalDate(valueOf(event), offset, dateOnly)),
  })
}

/** A select of choices. Its first option is empty unless `empty` is false. */
const select = (options: Resolved, value: string, choices: DruxtChoice[], empty: string | false) => h('select', control(options, {
  placeholder: undefined,
  value,
  onChange: (event: Event) => options.onInput?.(valueOf(event)),
}), [
  ...(empty === false ? [] : [h('option', { value: '', selected: !value }, empty)]),
  ...choices.map((choice) => h('option', { value: choice.value, selected: choice.value === value }, choice.label)),
  // A value the choices do not hold stays selectable, so it is never lost.
  ...(value && !choices.some((choice) => choice.value === value) ? [h('option', { value, selected: true }, value)] : []),
])

// Form: one control per kind of widget, keyed as `widgetKindOf()` names them. Every other kind is edited as JSON.
const form: Partial<Record<DruxtWidgetKind, Render>> = {
  checkbox: (item, options) => h('input', control(options, {
    type: 'checkbox',
    checked: !!item,
    placeholder: undefined,
    onChange: (event: Event) => options.onInput?.((event.target as HTMLInputElement).checked),
  })),

  datetime: (item, options) => isObject(item) ? json(item, options) : dateInput(item, options, control(options, {}), (value) => options.onInput?.(value)),

  // A start and an end, each with its own label, as Drupal labels them.
  daterange: (item, options) => {
    if (item !== undefined && item !== null && !isObject(item)) return json(item, options)
    const range = (item || {}) as Item
    const endId = `${options.id}-end`
    const write = (key: string) => (value: string | undefined) => options.onInput?.({ ...range, [key]: value })
    return [
      h('label', { for: options.id }, named(options, 'Start date')),
      dateInput(range.value, options, control(options, { name: partName(options, 'value') }), write('value')),
      h('label', { for: endId }, named(options, 'End date')),
      dateInput(range.end_value ?? range.value, options, { id: endId, name: partName(options, 'end_value'), ...described(options) }, write('end_value')),
    ]
  },

  email: input('email'),
  telephone: input('tel'),
  url: input('url'),

  string: (item, options) => options.schema.type?.includes('textarea')
    ? h('textarea', control(options, { rows: display(options).rows, value: text(item), onInput: (event: Event) => options.onInput?.(valueOf(event)) }))
    : input('text')(item, options),

  // The value keeps its type. A decimal's string keeps its scale.
  number: (item, options) => h('input', control(options, {
    type: 'number',
    step: 'any',
    value: item ?? '',
    onInput: (event: Event) => options.onInput?.(toNumber(valueOf(event), item, options.schema)),
  })),

  // The value is edited, and its format is kept.
  //
  // - `text_textfield` is a text input.
  // - `text_textarea_with_summary` has a summary textarea before the body when the field shows a summary or the value
  //   has one, as Drupal's widget does.
  text: (item, options) => {
    const write = (key: string) => (event: Event) => options.onInput?.(isObject(item) ? { ...item, [key]: valueOf(event) } : key === 'value' ? valueOf(event) : { value: text(item), [key]: valueOf(event) })
    if (options.schema.type === 'text_textfield') return h('input', control(options, { type: 'text', size: display(options).size, value: text(item), onInput: write('value') }))
    const body = h('textarea', control(options, { rows: display(options).rows, value: text(item), onInput: write('value') }))
    const summary = isObject(item) && typeof item.summary === 'string' ? item.summary : ''
    if (options.schema.type !== 'text_textarea_with_summary' || (!summary && !options.schema.settings?.config?.display_summary)) return body
    const summaryId = `${options.id}-summary`
    return [
      h('label', { for: summaryId }, named(options, 'Summary')),
      h('textarea', { id: summaryId, name: partName(options, 'summary'), rows: display(options).summary_rows, value: summary, 'aria-describedby': options.describedBy || undefined, onInput: write('summary') }),
      h('label', { for: options.id }, named(options, options.label || options.schema.id)),
      body,
    ]
  },

  // The URI and the title, each in its own input with its own label, as Drupal labels them. In a field that allows
  // several values, each label names its value.
  link: (item, options) => {
    if (item !== undefined && item !== null && !isObject(item)) return json(item, options)
    const link = (item || {}) as Item
    const write = (key: string) => (event: Event) => options.onInput?.({ ...link, [key]: valueOf(event) })
    const titleId = `${options.id}-title`
    return [
      h('label', { for: options.id }, named(options, 'URL')),
      h('input', control(options, { type: 'text', name: partName(options, 'uri'), placeholder: display(options).placeholder_url || undefined, value: link.uri ?? '', onInput: write('uri') })),
      h('label', { for: titleId }, named(options, 'Link text')),
      h('input', { id: titleId, name: partName(options, 'title'), ...described(options), 'required': undefined, 'aria-required': undefined, type: 'text', placeholder: display(options).placeholder_title || undefined, value: link.title ?? '', onInput: write('title') }),
    ]
  },

  // The alias is edited. Its path id and language are kept.
  path: (item, options) => {
    const path = (isObject(item) ? item : {}) as Item
    return h('input', control(options, { type: 'text', value: path.alias ?? '', onInput: (event: Event) => options.onInput?.({ ...path, alias: valueOf(event) }) }))
  },

  // The site's languages, by their labels.
  language: (item, options) => select(options, text(item), options.choices || [], options.required ? false : '- None -'),

  // The states the workflow allows from the current one, by their labels. It is a text input when the workflow could
  // not be read with the form's credentials.
  moderation: (item, options) => options.choices?.length ? select(options, text(item), options.choices, false) : input('text')(item, options),
}

/** A choice a select, a set of buttons or a reference picker offers: its value as a string, its label and thumbnail. */
export interface DruxtChoice {
  value: string
  label: string
  /** A media item's thumbnail URL. */
  thumbnail?: string
  /** A reference's target type. */
  type?: string
}

/** What `renderChoices()` takes. */
export interface RenderChoicesOptions {
  /** The widget's kind. */
  kind: 'select' | 'buttons' | 'autocomplete' | 'media'
  /** The control's id. Each button's id is `<id>-<index>`, and the first is `id` itself. */
  id: string
  /** The control's name, the field id. */
  name?: string
  /** The field's label. */
  label: string
  /** Whether the field allows several values. */
  multiple: boolean
  required?: boolean
  describedBy?: string
  invalid?: boolean
  /** The site's attributes for the control. */
  attrs?: Record<string, unknown>
  /** The selected values, in order. */
  selected: string[]
  /** Every choice, when known: a list's allowed values, or the candidates once loaded. */
  choices?: DruxtChoice[]
  /** Renders a selected value's label, through its own entity when no choice holds it. */
  selectedLabel: (value: string, render: (choice: Pick<DruxtChoice, 'label' | 'thumbnail'>) => VNodeChild) => VNodeChild
  /** Shows the selected labels alone, because the reader may not list the candidates. */
  readOnly?: boolean
  /** Called with the selected values. */
  onChange: (values: string[]) => void
  /** Called when the control takes the focus, to load the candidates. */
  onFocus?: () => void
  /** A picker's search text. */
  search?: string
  /** Called with a picker's search text. */
  onSearch?: (text: string) => void
  /** A picker's matches for its search. */
  results?: DruxtChoice[]
  /** Text a picker offers to create, when the field creates entities and no match has that label. */
  create?: string
  /** Called with the text to create. */
  onCreate?: (text: string) => void
  /** A picker's active match, by its index among the matches and the create entry, or -1 for none. */
  active?: number
  /** Called with the match the arrow keys move to. */
  onActive?: (index: number) => void
  /** Where a thumbnail's URL points from the site. */
  fileUrl?: (url: string) => string
}

/**
 * Renders a widget that edits the whole field at once.
 *
 * - `options_select`: a `<select>`, multiple when the field allows several values.
 * - `options_buttons`: radios or checkboxes.
 * - `entity_reference_autocomplete` and `media_library_widget`: a reference picker. It shows the selected values as
 *   removable labels, and a search box with its matches.
 *
 * A field that is not required, and holds one value, offers `- None -` or `N/A`, as Drupal's widgets do.
 *
 * @param options - The widget's kind, its choices, the selected values and the handlers.
 * @returns The control, or its parts.
 */
export function renderChoices(options: RenderChoicesOptions): VNodeChild {
  const { id, selected, multiple, required } = options
  const aria = {
    'aria-describedby': options.describedBy || undefined,
    'aria-invalid': options.invalid ? 'true' : undefined,
    'aria-required': required ? 'true' : undefined,
  }
  const listed = options.choices || []
  // The selected values no choice holds, labelled by their own entity.
  const others = selected.filter((value) => !listed.some((choice) => choice.value === value))
  // A media item's thumbnail, drawn small. JSON:API gives the source file, never an image style, without a backend
  // module.
  const thumb = (url?: string) => (url && options.kind === 'media' ? [h('img', { src: options.fileUrl ? options.fileUrl(url) : url, alt: '', width: 64, loading: 'lazy', decoding: 'async', style: 'height:auto;max-width:64px' })] : [])
  if (options.readOnly) return h('ul', { ...options.attrs, id }, selected.map((value) => h('li', [options.selectedLabel(value, (choice) => [...thumb(choice.thumbnail), choice.label])])))

  if (options.kind === 'select') {
    const empty = multiple ? [] : [h('option', { value: '', selected: !selected.length }, required ? '- Select a value -' : '- None -')]
    return h('select', {
      ...options.attrs,
      id,
      name: options.name ? `${options.name}${multiple ? '[]' : ''}` : undefined,
      multiple: multiple || undefined,
      required: required || undefined,
      ...(multiple ? {} : { value: selected[0] ?? '' }),
      ...aria,
      onFocus: options.onFocus,
      onChange: (event: Event) => options.onChange([...(event.target as HTMLSelectElement).selectedOptions].map((option) => option.value).filter(Boolean)),
    }, [
      ...empty,
      ...listed.map((choice) => h('option', { value: choice.value, selected: selected.includes(choice.value) }, choice.label)),
      ...others.map((value) => options.selectedLabel(value, (choice) => h('option', { value, selected: true }, choice.label))),
    ])
  }

  if (options.kind === 'buttons') {
    const type = multiple ? 'checkbox' : 'radio'
    const none = multiple || required ? [] : [{ value: '', label: 'N/A' }]
    // The first button's input has the widget's own id, which the field's label names.
    const inputIdOf = (index: number) => (index ? `${id}-${index}` : id)
    const button = (value: string, index: number, label: (input: VNode) => VNodeChild) => {
      const inputId = inputIdOf(index)
      const checked = value ? selected.includes(value) : !selected.length
      const input = h('input', {
        ...(index ? {} : options.attrs),
        type,
        id: inputId,
        name: options.name,
        value,
        checked,
        required: (required && !multiple) || undefined,
        ...aria,
        onChange: (event: Event) => {
          const on = (event.target as HTMLInputElement).checked
          options.onChange(multiple ? (on ? [...selected, value] : selected.filter((other) => other !== value)) : value ? [value] : [])
        },
      })
      return h('div', [input, label(input)])
    }
    const choices = [...none, ...listed]
    return [
      ...choices.map((choice, index) => button(choice.value, index, () => h('label', { for: inputIdOf(index) }, choice.label))),
      ...others.map((value, index) => button(value, choices.length + index, () => options.selectedLabel(value, (choice) => h('label', { for: inputIdOf(choices.length + index) }, choice.label)))),
    ]
  }

  // A picker: the selected values as removable labels, then the search box and its matches.
  const pick = (value: string) => options.onChange(multiple ? [...selected.filter((other) => other !== value), value] : [value])
  const results = (options.results || []).filter((choice) => !selected.includes(choice.value))
  const listbox = `${id}-listbox`
  const open = results.length > 0 || !!options.create
  // The matches, then the create entry, as the arrow keys move through them.
  const entries = [...results.map((choice) => () => pick(choice.value)), ...(options.create ? [() => options.onCreate?.(options.create!)] : [])]
  const active = open && options.active !== undefined && options.active >= 0 && options.active < entries.length ? options.active : -1
  const optionId = (index: number) => `${listbox}-${index}`
  const chips = selected.map((value) => h('li', [options.selectedLabel(value, (choice) => [
    ...thumb(choice.thumbnail),
    h('span', choice.label),
    h('button', { 'type': 'button', 'aria-label': `Remove ${choice.label}`, 'onClick': () => options.onChange(selected.filter((other) => other !== value)) }, '×'),
  ])]))
  return [
    ...(chips.length ? [h('ul', chips)] : []),
    h('label', { for: id, style: VISUALLY_HIDDEN }, `Search ${options.label}`),
    h('input', {
      ...options.attrs,
      'type': 'search',
      id,
      'name': options.name,
      'role': 'combobox',
      'autocomplete': 'off',
      'aria-autocomplete': 'list',
      'aria-expanded': open ? 'true' : 'false',
      'aria-controls': listbox,
      'aria-activedescendant': active >= 0 ? optionId(active) : undefined,
      'value': options.search ?? '',
      ...aria,
      'required': (required && !selected.length) || undefined,
      'onFocus': options.onFocus,
      'onInput': (event: Event) => options.onSearch?.(valueOf(event)),
      'onKeydown': (event: KeyboardEvent) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          if (!entries.length) return
          const next = event.key === 'ArrowDown' ? Math.min(active + 1, entries.length - 1) : Math.max(active - 1, 0)
          options.onActive?.(next)
          return
        }
        if (event.key !== 'Enter') return
        event.preventDefault()
        // The active match, else the first.
        entries[active >= 0 ? active : 0]?.()
      },
    }),
    h('ul', { id: listbox, role: 'listbox', hidden: !open || undefined }, [
      ...results.map((choice, index) => h('li', { 'id': optionId(index), 'role': 'option', 'aria-selected': index === active ? 'true' : 'false', 'onClick': () => pick(choice.value) }, [...thumb(choice.thumbnail), choice.label])),
      ...(options.create ? [h('li', { 'id': optionId(results.length), 'role': 'option', 'aria-selected': results.length === active ? 'true' : 'false', 'onClick': () => options.onCreate?.(options.create!) }, `Add “${options.create}”`)] : []),
    ]),
  ]
}

/**
 * Renders an entity's label through a nested DruxtEntity that renders quietly, as a reference label does.
 *
 * The render function gets the label and, for a media item, its thumbnail's URL. They come from what the store holds,
 * or from one request for the entity's label fields.
 *
 * A denied or missing entity renders nothing.
 *
 * @param item - The entity's type and uuid.
 * @param lang - The URL's language prefix.
 * @param render - Renders the label.
 * @returns The nested entity.
 */
export function renderEntityLabel(item: { type: string, uuid: string }, lang: string | undefined, render: (choice: Pick<DruxtChoice, 'label' | 'thumbnail'>) => VNodeChild): VNode {
  const media = item.type.startsWith('media--')
  const query = media ? { fields: [...labelFields(item.type), 'thumbnail'], include: ['thumbnail'], schema: false, depth: 0 } : { fields: labelFields(item.type), include: [], schema: false, depth: 0 }
  return h(DruxtFieldQuiet, null, {
    default: () => h(component('DruxtEntity'), { type: item.type, uuid: item.uuid, langcode: lang, settings: { query } }, {
      default: ({ entity: resource }: { entity: DruxtEntityModel }) => {
        const file = (resource?.relationships?.thumbnail as { data?: { id?: string } } | undefined)?.data?.id
        const url = file ? (resource?.included?.find((included) => included.id === file)?.attributes?.uri as { url?: string } | undefined)?.url : undefined
        return render({ label: entityLabel(resource) || item.uuid, ...(url ? { thumbnail: url } : {}) })
      },
    }),
  })
}

export { widgetKindOf }

/** What `renderWidget()` takes. */
export interface RenderWidgetOptions {
  /** The field's schema, with the display's `config`. */
  schema: DruxtFieldSchema
  /** The widget's kind, from `widgetKindOf()`. */
  kind: string
  /** The base of the field's ids. Each control's id is `<id>-<delta>`, and the description's and error's follow it. */
  id: string
  /** The field's label text. */
  label?: string
  /** The label element for a widget with one control, as DruxtField's `label` slot renders it. */
  labelNode?: VNodeChild
  /** The label's classes, for a fieldset's legend. */
  labelClasses?: string[]
  /** Each item's control, in order. */
  controls: VNodeChild[]
  /**
   * Whether the field allows several values. The widget is then a fieldset, and each control is labelled with its
   * value.
   */
  multiple?: boolean
  /** The field's error messages. */
  errors?: string[]
  /** The anchors that name the field, for the widget's element. */
  anchors?: Record<string, string>
  /**
   * Gets Druxt's classes for an element of the widget, after the site's policy and hooks. The default output's
   * classes are used when this is not set.
   */
  classNames?: (ctx: DruxtClassContext) => string[]
}

// `GROUPED` holds the widgets whose control has several parts, so their widget is a fieldset. `WHOLE` holds the
// widgets that edit the whole field.
const GROUPED = new Set(['autocomplete', 'buttons', 'daterange', 'link', 'media', 'reference'])
const WHOLE = new Set(['autocomplete', 'buttons', 'media', 'select'])

/** A block element Drupal's field markup allows, which a `<p>` cannot hold. */
const BLOCK = /<(?:p|ul|ol|li|pre)[\s>]/

/** The ids a widget's controls are described by: its description's and its error's, for those it has. */
export const widgetDescribedBy = (id: string, description: unknown, errors: unknown[] = []): string | undefined =>
  [typeof description === 'string' && filterFieldMarkup(description.trim()) ? `${id}-description` : '', errors.length ? `${id}-error` : '']
    .filter(Boolean).join(' ') || undefined

/**
 * Renders a form field's widget around its controls, with DruxtField's default output.
 *
 * The widget is a `<div>` with `druxt-form__widget` and `druxt-form__widget--<kind>`. It holds, in this order:
 *
 * - The label.
 * - The control. A checkbox comes before its label.
 * - The field's description, as `p.druxt-form__description`. Its markup is filtered by `filterFieldMarkup()`, as
 *   Drupal filters it. It is a `<div>` when it holds a block, such as a list.
 * - The field's errors, as `p.druxt-form__error`.
 *
 * A widget with several controls is a `<fieldset>` with the label as its `<legend>`. Such a widget has a link's two
 * inputs, a reference's nested form, or one control per value of a field that allows several. Each value's control
 * then has a label of its own, visually hidden, that names the value as Drupal names it: `Tags (value 1)`.
 *
 * @param options - The schema, the kind, the label, the controls, the errors and the classes.
 * @returns The widget.
 *
 * @example @lang ts
 * renderWidget({ schema, kind: 'string', id, label: 'Title', labelNode, controls: [input] })
 */
export function renderWidget(options: RenderWidgetOptions): VNode {
  const names = options.classNames || druxtClassNames
  const classOf = (ctx: DruxtClassContext): { class?: string[] } => {
    const list = names(ctx)
    return list.length ? { class: list } : {}
  }
  const facts = { field: options.schema.id, formatter: options.schema.type || undefined, multiple: !!options.multiple }
  const description = typeof options.schema.description === 'string' ? filterFieldMarkup(options.schema.description.trim()) : ''
  const errors = options.errors || []
  const parts = [
    // Drupal's markup, filtered as Drupal filters a field's description. It is a `<div>` when it holds a block. The
    // browser's parser would split a `<p>` inside a `<p>`, and the page would not hydrate.
    ...(description ? [h(BLOCK.test(description) ? 'div' : 'p', { id: `${options.id}-description`, ...classOf({ element: 'widget', part: 'description', ...facts }), innerHTML: description })] : []),
    ...(errors.length ? [h('p', { id: `${options.id}-error`, ...classOf({ element: 'widget', part: 'error', ...facts }) }, errors.join(' '))] : []),
  ]
  const root = { ...classOf({ element: 'widget', kind: options.kind, ...facts }), ...options.anchors }
  // A control of several parts, such as a link's two inputs, a group of buttons, a picker or a reference's nested form.
  const grouped = GROUPED.has(options.kind) || options.controls.some((control) => Array.isArray(control))
  // A whole-field control edits every value at once, so it has no control per value.
  const whole = WHOLE.has(options.kind)
  const fieldset = (options.multiple && !(whole && options.kind === 'select')) || grouped
  if (!fieldset) {
    const [control] = options.controls
    const labelled = options.kind === 'checkbox' ? [control, options.labelNode] : [options.labelNode, control]
    return h('div', root, [...labelled.filter((child) => child !== undefined), ...parts])
  }
  const legend = options.label ? [h('legend', options.labelClasses?.length ? { class: options.labelClasses } : {}, options.label)] : []
  // A value's own label, visually hidden, for a control that has none of its own.
  const valueLabel = (delta: number) => h('label', { for: `${options.id}-${delta}`, style: VISUALLY_HIDDEN }, `${options.label || options.schema.id} (value ${delta + 1})`)
  const controls = options.controls.flatMap((control, delta) => {
    if (!options.multiple || grouped || whole) return [control]
    return options.kind === 'checkbox' ? [control, valueLabel(delta)] : [valueLabel(delta), control]
  })
  const describedBy = options.kind === 'reference' || whole ? { 'aria-describedby': widgetDescribedBy(options.id, description, errors) } : {}
  return h('fieldset', { ...root, ...describedBy }, [...legend, ...controls, ...parts])
}

/** The options with the item's attributes and classes worked out, or none of them when bare. */
const resolve = (kind: DruxtFieldKind, options: RenderItemOptions): Resolved => {
  if (options.bare) return { ...options, attrs: {}, classes: [], anchors: undefined, nested: { deferred: false } }
  const { class: siteClass, style, ...attrs } = options.attrs || {}
  // An empty style, such as `''` from a wrapper, adds nothing but an empty attribute, so it is left off.
  if (!isEmptyStyle(style)) attrs.style = style
  // A form control carries the site's class only. Its widget carries Druxt's.
  const own = options.schemaType === 'form' ? [] : classesOf(kind, options)
  return { ...options, attrs, classes: [siteClass, ...own].filter(Boolean), nested: { deferred: false } }
}

/**
 * Renders one item of a multi-value field as a list item.
 *
 * It is an `<li>` with the item's classes and attributes. It holds the item's output without them, with its text
 * bare. An item that renders nothing, such as a reference to a denied entity, has no `<li>`.
 *
 * @param kind - The field's kind, from `kindOf()`.
 * @param item - The item, as `itemsFor()` gives it.
 * @param options - As `renderItem()` takes them.
 * @returns The `<li>`.
 *
 * @example <caption>A wrapper's own list of a field's items</caption> @lang ts
 * import { renderListItem } from '@druxt/entity/runtime'
 *
 * h('ol', items.map((item) => renderListItem('reference_label', item, { schema, schemaType: 'view', relationship: true })))
 */
export function renderListItem(kind: DruxtFieldKind, item: unknown, options: RenderItemOptions): VNodeChild {
  return renderIn('li', kind, item, options)
}

/**
 * Renders an item's output in an element of its own. The element has the item's classes and attributes, and the
 * output is bare inside it.
 */
const renderIn = (tag: string, kind: DruxtFieldKind, item: unknown, options: RenderItemOptions): VNodeChild => {
  const attrs = own(resolve(kind, { ...options, bare: false }))
  return renderItem(kind, item, { ...options, bare: true, wrap: wrapIn(tag, attrs) })
}

/**
 * Renders one item of a field with DruxtField's default output.
 *
 * In a view, each item is a block `<div>`, as Drupal's field items are. It carries `druxt-field__item` with
 * `druxt-field__item--<kind>`, `druxt-field__item--<formatter>` and `druxt-field__item--<field>`. A field whose
 * cardinality allows several values also has `druxt-field__item--multiple`. Inside the `<div>`, without those
 * classes:
 *
 * - `text`: the `processed` HTML, which Drupal filtered, else the raw value as text. `text_trimmed` and
 *   `text_summary_or_trimmed` trim it to the formatter's `trim_length`.
 * - `string`: the value as text. `link_to_entity` links it to the field's entity. `basic_string` keeps line breaks as
 *   `<br>`. `language` names the language, in itself with `native_language`.
 * - `number`: the value as text, with the number's prefix and suffix. `number_integer` and `number_decimal` write
 *   their scale and separators.
 * - `list`: the allowed value's label.
 * - `boolean`: the formatter's on or off label.
 * - `datetime`: `<time datetime>`, in the named or custom format, with the time zone and the tooltip the formatter
 *   sets, or "time ago" text measured from `now`. A range holds a `<time>` for each end, joined by the formatter's
 *   separator, or by an en dash when it sets none.
 * - `link`: `<a>`, or `NuxtLink` for a path on the site, with `trim_length`, `url_only`, `url_plain`, `rel` and
 *   `target`. `link_separate` writes the title, then the URL as the link.
 * - `reference_label`: a link to the referenced entity's alias, through a nested DruxtEntity. A denied or missing
 *   entity renders nothing, and no item.
 * - `reference_id`: the target's id.
 * - `image`: a nested DruxtEntity that renders `<img src alt loading>`, linked as `image_link` sets.
 * - `file`: a nested DruxtEntity that renders `<a href>` from the file. Its text is the description or the file name.
 *   `file_url_plain` writes the URL. `file_table` renders a table row with the size, which carries the classes.
 * - A denied or missing image or file renders nothing, and no item.
 * - `email` and `telephone`: a `mailto:` or `tel:` link.
 * - `reference`: a nested DruxtEntity in the display's `view_mode`, which renders the item's element as its own. A
 *   denied or missing entity renders nothing, and no item.
 *
 * The formatter's settings are read from `schema.settings.display`. DruxtField resolves them first, with
 * `resolveFormatterSettings()`.
 *
 * In a form, it renders the control alone, and `renderWidget()` puts it in its widget. The control is one of:
 *
 * - A checkbox.
 * - A `date` or `datetime-local` input.
 * - A text or number input.
 * - A textarea.
 * - A labelled input for a link's URL, and one for its text.
 * - A `<details>` with DruxtEntityForm, for a relationship.
 * - A textarea for anything else, as JSON for an object.
 *
 * A control carries no Druxt class, only the site's. It names what describes it, whether it is invalid and whether it
 * is required.
 *
 * @param kind - The field's kind, from `kindOf()`.
 * @param item - The item, as `itemsFor()` gives it.
 * @param options - The schema, the schema type, the languages, the attributes and the input handler.
 * @returns The item's output, or `undefined` for none.
 *
 * @example @lang ts
 * renderItem('string', 'About Druxt', { schema, schemaType: 'view' })
 */
export function renderItem(kind: DruxtFieldKind, item: unknown, options: RenderItemOptions): VNodeChild {
  if (options.schemaType !== 'form' && !options.bare && !options.wrap && options.schema.type !== 'file_table') {
    // Every view item's element is a block, as Drupal's field items are, so consecutive values never run together.
    return renderIn('div', kind, item, options)
  }
  const resolved = resolve(kind, options)
  if (options.schemaType !== 'form') {
    const output = view[kind](item, resolved)
    // A nested entity wraps its own output.
    return resolved.nested.deferred ? output : emit(resolved, output)
  }

  const widget = widgetKindOf(kind, options.relationship, options.schema.type)
  const related = options.relationship ? asRelationship(item) : undefined
  if (related && widget === 'reference') {
    // The label goes through a nested DruxtEntity, as a reference label renders it, so the server and the browser
    // agree.
    return h('details', own(resolved), [
      h('summary', [quietEntity(related, resolved, (resource) => entityLabel(resource) || related.uuid)]),
      h(component('DruxtEntityForm'), { type: related.type, uuid: related.uuid, mode: related.mode, langcode: options.lang }),
    ])
  }
  return (form[widget] || json)(item, resolved)
}
