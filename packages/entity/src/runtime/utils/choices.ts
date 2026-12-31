import type { DruxtClient, JsonApiResource } from '@druxt/client'
import { ownValue } from '@druxt/core/routes'
import type { DruxtFieldSchema, SchemaField } from '@druxt/schema/types'

/** A choice a widget offers: its value as a string, the value it writes, and its label. */
export interface DruxtFieldChoice {
  value: string
  label: string
  /** The value the field holds, such as a list's integer key or a boolean. */
  raw: unknown
}

/**
 * Gets the choices a list or boolean field offers, without a request.
 *
 * - A list offers its allowed values, from its storage, by their labels.
 * - A boolean offers its on and off labels.
 *
 * Drupal stores allowed values as a list of `{ value, label }` or as a map of keys to labels. Both are read.
 *
 * @param field - The field's schema.
 * @param boolean - Whether the field is a boolean, which offers its on and off labels.
 * @returns The choices, or undefined for a field that is neither.
 *
 * @example @lang js
 * allowedChoices({ settings: { storage: { allowed_values: [{ value: 'easy', label: 'Easy' }] } } })
 * // [{ value: 'easy', label: 'Easy', raw: 'easy' }]
 */
export function allowedChoices(field: Pick<SchemaField, 'settings'> & { type?: string | null }, boolean = false): DruxtFieldChoice[] | undefined {
  const config = (field.settings?.config || {}) as Record<string, unknown>
  if (boolean) {
    return [
      { value: '1', label: String(config.on_label || 'On'), raw: true },
      { value: '0', label: String(config.off_label || 'Off'), raw: false },
    ]
  }
  const allowed = (field.settings?.storage as { allowed_values?: unknown } | undefined)?.allowed_values ?? (field.settings as { allowed_values?: unknown } | undefined)?.allowed_values
  if (Array.isArray(allowed)) return (allowed as Array<{ value?: unknown, label?: unknown }>).map((option) => ({ value: String(option.value), label: String(option.label ?? option.value), raw: option.value }))
  if (allowed && typeof allowed === 'object') return Object.entries(allowed as Record<string, unknown>).map(([key, label]) => ({ value: key, label: String(label ?? key), raw: key }))
  return undefined
}

/**
 * Reads the site's languages, by their labels, for `language_select`.
 *
 * They are read through the client, with the form's credentials. They are the configurable languages, with
 * `Not specified` and `Not applicable` among them.
 *
 * The result is empty when Drupal does not list them to the reader.
 *
 * @param client - The Druxt client.
 * @param lang - The URL's language prefix.
 * @returns The choices.
 */
export async function loadLanguages(client: DruxtClient, lang?: string): Promise<DruxtFieldChoice[]> {
  try {
    const collection = await client.getCollection('configurable_language--configurable_language', { 'fields[configurable_language--configurable_language]': 'drupal_internal__id,label,weight' }, lang || '')
    return ((collection.data || []) as JsonApiResource[])
      .sort((a, b) => Number(a.attributes?.weight ?? 0) - Number(b.attributes?.weight ?? 0))
      .map((language) => ({ value: String(language.attributes?.drupal_internal__id), label: String(language.attributes?.label ?? language.attributes?.drupal_internal__id), raw: language.attributes?.drupal_internal__id }))
  } catch {
    return []
  }
}

/** A content moderation workflow's settings, as JSON:API gives a `workflow--workflow`. */
interface WorkflowSettings {
  states?: Record<string, { label?: string, weight?: number }>
  transitions?: Record<string, { from?: string[], to?: string, weight?: number }>
  entity_types?: Record<string, string[]>
  default_moderation_state?: string
  /** The transitions the user may use, by id, when a backend module exposes them. */
  permitted_transitions?: string[]
}

/** What `loadTransitions()` gives: the states to offer, and whether they follow the user's permitted transitions. */
export interface DruxtTransitionChoices {
  /** The current state, then the states it may move to. Undefined when the workflow is not readable. */
  choices?: DruxtFieldChoice[]
  /** Whether the workflow named the user's permitted transitions. The choices are then only those. */
  filtered: boolean
}

/**
 * Reads the states a content moderation workflow lets an entity move to from its current state, by their labels.
 *
 * It is for `moderation_state_default`. The current state comes first, then each transition's target in the
 * workflow's order.
 *
 * The workflow comes from one of two places:
 *
 * 1. The workflow the reader may read through the client.
 * 2. Else the copy the form schema carries from the build.
 *
 * When neither has it, the choices are undefined, and the widget is then a text input.
 *
 * Drupal's JSON:API says nothing of the user's own permissions. So the transitions are the workflow's, unless the
 * workflow names the user's `permitted_transitions`, as a backend module may add.
 *
 * @param client - The Druxt client.
 * @param field - The field's schema, whose config names the entity type and bundle.
 * @param current - The current state, or none for a new entity, which starts in the workflow's default state.
 * @param lang - The URL's language prefix.
 * @returns The choices, and whether they follow the user's permitted transitions.
 */
export async function loadTransitions(client: DruxtClient, field: Pick<DruxtFieldSchema, 'config' | 'settings'>, current: unknown, lang?: string): Promise<DruxtTransitionChoices> {
  const { entityType, bundle } = field.config || {}
  // The workflow the reader may read comes first, because it can name the reader's own permitted transitions. Else
  // the form schema's copy from the build is used.
  let workflows: JsonApiResource[] = []
  try {
    workflows = ((await client.getCollection('workflow--workflow', undefined, lang || '')).data || []) as JsonApiResource[]
  } catch {
    // Not readable with the form's credentials.
  }
  const settings = workflows.map((item) => item.attributes?.type_settings as WorkflowSettings | undefined)
    .find((item) => !!bundle && !!ownValue(item?.entity_types, entityType)?.includes(bundle))
    ?? field.settings?.workflow as WorkflowSettings | undefined
  if (!settings?.states) return { filtered: false }
  const permitted = Array.isArray(settings.permitted_transitions) ? new Set(settings.permitted_transitions) : undefined
  const state = typeof current === 'string' && current ? current : settings.default_moderation_state || 'draft'
  const targets = Object.entries(settings.transitions || {})
    .filter(([id, transition]) => transition.from?.includes(state) && transition.to && (!permitted || permitted.has(id)))
    .sort(([, a], [, b]) => Number(a.weight ?? 0) - Number(b.weight ?? 0))
    .map(([, transition]) => transition.to!)
  // A state is Drupal's own name. One every object inherits a member for, such as `constructor`, is a state only
  // when the workflow has it.
  const states = [...new Set([state, ...targets])].filter((id) => ownValue(settings.states, id))
  return { choices: states.map((id) => ({ value: id, label: String(ownValue(settings.states, id)!.label || id), raw: id })), filtered: !!permitted }
}
