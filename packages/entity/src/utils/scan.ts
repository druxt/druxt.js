import type { DruxtWrapperFields } from '@druxt/core/fields'

// A mention of the entity. It is one of:
//
// - `entity`, `model`, `attributes` or `relationships` as a name of its own.
// - `props.entity`.
// - `$props`.
//
// A name that is another object's property, such as `el.attributes`, is not a mention. The dots of a spread do not
// make a name a property.
//
// A mention that is part of a direct field read is followed. Any other mention means every field.
const MENTION = /\$props\b|\bprops\??\.entity\b|(?<![\w$])(?<!(?<!\.)\.)(?:entity|model|attributes|relationships)\b/g

// A direct field read: `entity.attributes.field_x`, `props.entity.relationships.field_x`,
// `model.value.attributes.x`, `attributes.field_x` or `attributes['field_x']`.
//
// Optional chaining is allowed, as in `entity.value?.attributes?.field_x`. A chain that does not end in a named field
// is not a direct read.
const READ = /(?:(?:\$?props\??\.)?(?:entity|model)(?:\??\.value)?\??\.)?(?:attributes|relationships)(?:\??\.([a-z_]\w*)|(?:\?\.)?\[\s*['"`]([a-z_]\w*)['"`]\s*\])/g

// A binding of the composable's entity or model, as in `const { entity, fields } = useDruxtEntity(props)`. Its own
// reads are followed. A renaming binding, `{ entity: e }`, is not followed.
const BINDING = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*useDruxtEntity\s*\(/g

/**
 * Finds the fields a wrapper component's source reads from its entity, for `query.schema: 'auto'`.
 *
 * A wrapper yields a field list only when every mention of its entity is a direct field read.
 *
 * - A mention is `entity`, `props.entity`, `model`, `attributes`, `relationships` or `$props`.
 * - A direct field read is one such as `entity.attributes.field_x`, `entity.value?.attributes?.field_x` or
 *   `relationships.field_x`.
 *
 * Any other mention makes the wrapper read every field, because an unknown read is never answered with less. Such a
 * mention is one of these:
 *
 * - `:entity` handed to a child.
 * - A cast.
 * - A chain that ends before a field.
 * - A computed or a function that holds the entity.
 * - A `v-for` over its attributes.
 * - `{{ entity }}`.
 *
 * Beside the reads, these also name a field:
 *
 * - `<DruxtField field="<name>">`.
 * - A slot named by a field, such as `#field_tags`.
 * - `fields.<name>` from `useDruxtEntity()`.
 * - `related()` and `loadRelated()` with a quoted name.
 *
 * @param source - The component's source, a single-file component or a script.
 * @returns The field names, or `*` for every field.
 *
 * @example @lang js
 * scanWrapperFields('<p>{{ entity.attributes.field_subtitle }}</p>') // ['field_subtitle']
 * scanWrapperFields('<p>{{ entity?.attributes?.field_subtitle }}</p>') // ['field_subtitle']
 * scanWrapperFields('<p>{{ entity?.attributes }}</p>') // '*'
 */
export function scanWrapperFields(source: string): DruxtWrapperFields {
  // A relationship read by a computed name could be any field.
  if (/\b(?:loadRelated|related)\(\s*(?!['"`]\w+['"`])/.test(source)) return '*'
  // The spans every mention must fall in: the direct reads, and the composable's plain bindings.
  const covered: Array<[number, number]> = []
  const fields = new Set<string>()
  for (const match of source.matchAll(READ)) {
    covered.push([match.index, match.index + match[0].length])
    fields.add((match[1] ?? match[2])!)
  }
  for (const match of source.matchAll(BINDING)) {
    if (/\b(?:entity|model)\s*:/.test(match[1]!)) return '*'
    covered.push([match.index, match.index + match[0].length])
  }
  for (const match of source.matchAll(MENTION)) {
    const at = match.index
    if (!covered.some(([from, to]) => at >= from && at < to)) return '*'
  }
  const named: Array<[RegExp, (name: string) => string]> = [
    // `<DruxtField field="name">`.
    [/<DruxtField\b[^>]*\sfield=["']([a-z_]\w*)["']/gi, (name) => name],
    // A slot named by a field, `#field_tags` or `v-slot:field-tags`.
    [/(?:#|v-slot:)(field[_-][\w-]+)/g, (name) => name.replaceAll('-', '_')],
    // `fields.name`, `fields.value.name`, as a useDruxtEntity() destructure reads it.
    [/\bfields(?:\.value)?\??\.([a-z_]\w*)/gi, (name) => name],
    // `related('name')` and `loadRelated('name')`.
    [/\b(?:loadRelated|related)\(\s*['"`]([a-z_]\w*)['"`]/gi, (name) => name],
  ]
  for (const [pattern, map] of named) {
    for (const match of source.matchAll(pattern)) fields.add(map(match[1]!))
  }
  // `fields.value` is the computed ref's own property, not a field.
  fields.delete('value')
  return [...fields].sort()
}
