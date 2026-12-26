import type { DruxtClient, JsonApiResource } from '@druxt/client'
import type { SchemaField } from '@druxt/schema/types'
import { labelKeyFor } from '../field'
import { targetTypes } from './include'

/** An entity a reference widget offers: its type, id and label, and a media item's thumbnail URL. */
export interface DruxtCandidate {
  type: string
  id: string
  label: string
  /** A media item's thumbnail, as Drupal gives its URL. */
  thumbnail?: string
}

/** What a reference widget reads its candidates with. */
export interface CandidateQuery {
  /** The text to search the labels for. Every candidate when not set. */
  search?: string
  /** How many to read at most. `Infinity` reads every one. */
  limit: number
  /** The URL's language prefix. */
  lang?: string
  /** The language labels are sorted in. */
  langcode?: string
}

/** What `loadCandidates()` answers: the candidates, and whether Drupal holds more than the limit. */
export interface CandidateResult {
  items: DruxtCandidate[]
  more: boolean
}

// JSON:API's own page limit.
const PAGE = 50

/** A reference field's handler settings, from its field config. */
const handlerSettings = (field: Pick<SchemaField, 'settings'>): Record<string, unknown> =>
  ((field.settings?.config as { handler_settings?: Record<string, unknown> } | undefined)?.handler_settings) || {}

/**
 * Finds the resource type a reference widget creates a new entity as, for text no candidate matches.
 *
 * The widget offers a new entity when its handler has `auto_create`. The type is the `auto_create_bundle`'s, or else
 * the one target bundle's.
 *
 * @param field - The field's schema.
 * @returns The resource type to create, or undefined when the field creates none.
 */
export function autoCreateType(field: Pick<SchemaField, 'settings'>): string | undefined {
  const settings = handlerSettings(field)
  if (!settings.auto_create) return undefined
  const types = targetTypes(field) || []
  const bundle = settings.auto_create_bundle
  const entityType = types[0]?.split('--')[0]
  if (typeof bundle === 'string' && bundle && entityType) return `${entityType}--${bundle}`
  return types.length === 1 ? types[0] : undefined
}

/**
 * Reads the entities a reference widget offers, through the client with the form's credentials.
 *
 * - It reads the target bundles' labels.
 * - `search` filters them with the widget's `match_operator`, or `CONTAINS` when it sets none.
 * - Each target type is read up to `limit` on its own. Then the types are merged and cut to the limit.
 * - A media item's thumbnail comes with it.
 *
 * The order depends on the handler's sort:
 *
 * - Labels sorted by `name` are sorted here, with `Intl.Collator` in the language. Drupal does not sort translated
 *   names.
 * - In any other order, the types take turns.
 *
 * @param client - The Druxt client.
 * @param field - The reference field's schema.
 * @param query - The search, the limit and the language.
 * @returns The candidates, and whether Drupal holds more.
 * @throws The client's error, such as a 403 for a target the reader may not list.
 */
export async function loadCandidates(client: DruxtClient, field: Pick<SchemaField, 'settings'>, query: CandidateQuery): Promise<CandidateResult> {
  const types = targetTypes(field) || []
  const operator = String((field.settings?.display as Record<string, unknown> | undefined)?.match_operator || 'CONTAINS')
  // Each type's candidates are read on a budget of their own, so the first type never uses up the others' share.
  const found: DruxtCandidate[][] = []
  let more = false
  for (const type of types) {
    const key = labelKeyFor(type)
    const media = type.startsWith('media--')
    const params: Record<string, string> = {
      [`fields[${type}]`]: media ? `${key},thumbnail` : key,
      'page[limit]': String(Math.min(PAGE, query.limit + 1)),
      ...(media ? { 'include': 'thumbnail', 'fields[file--file]': 'uri' } : {}),
      ...(query.search ? { [`filter[${key}][operator]`]: operator, [`filter[${key}][value]`]: query.search } : {}),
    }
    const own: DruxtCandidate[] = []
    let offset = 0
    // Reading one more than the limit shows that the type holds more.
    while (own.length <= query.limit) {
      const page = await client.getCollection(type, { ...params, 'page[offset]': String(offset) }, query.lang || '')
      const data = (page.data || []) as JsonApiResource[]
      const files = new Map(((page as { included?: JsonApiResource[] }).included || []).map((file) => [file.id, file]))
      for (const resource of data) {
        const thumb = (resource.relationships?.thumbnail?.data as { id?: string } | undefined)?.id
        const url = thumb ? ((files.get(thumb)?.attributes?.uri as { url?: string } | undefined)?.url) : undefined
        own.push({ type, id: resource.id, label: String(resource.attributes?.[key] ?? resource.id), ...(url ? { thumbnail: url } : {}) })
      }
      if (!page.links?.next || !data.length) break
      offset += data.length
    }
    if (own.length > query.limit) more = true
    found.push(own)
  }
  const sort = (handlerSettings(field).sort as { field?: unknown } | undefined)?.field
  let items: DruxtCandidate[]
  if (sort === 'name' || (typeof sort === 'string' && types.some((type) => labelKeyFor(type) === sort))) {
    const collator = new Intl.Collator(query.langcode || undefined)
    items = found.flat().sort((a, b) => collator.compare(a.label, b.label))
  } else {
    // The handler names no label order. One is taken from each type in turn, so the limit cuts every type alike.
    const longest = Math.max(0, ...found.map((own) => own.length))
    items = Array.from({ length: longest }, (_, at) => found.flatMap((own) => (at < own.length ? [own[at]!] : []))).flat()
  }
  return { items: items.slice(0, query.limit), more: more || items.length > query.limit }
}
