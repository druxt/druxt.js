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

// A call of the composable, up to its opening parenthesis. A type argument may stand before the parenthesis, as in
// `useDruxtEntity<NodeRecipe>(props)`. A type argument with parentheses of its own, such as a function type, is a
// call too: it is matched up to its `<`, where no binding ends, so no binding follows it.
const CALL = /\buseDruxtEntity\s*(?:<[^()]*>\s*)?\(|\buseDruxtEntity\s*</g

// The call a binding follows, up to its opening parenthesis. A type may stand before it, as in
// `const ctx: UseDruxtEntity = useDruxtEntity(props)`. Nothing is chained on its result. A call in its arguments has
// no call in its own: `useDruxtEntity(defineProps(druxtEntityProps))` is followed, and `useDruxtEntity(a(b(c)))` is
// not.
const BOUND = /\s*(?::[^=,;(){}\n]*)?=\s*useDruxtEntity\s*(?:<[^()]*>\s*)?\((?=(?:[^()]|\([^()]*\))*\)(?!\s*[.?[(`]|[^\S\n]*!))/

// A binding of the composable's entity or model, as in `const { entity, fields } = useDruxtEntity(props)`. Its own
// reads are followed. A renaming binding, `{ entity: e }` or `{ loadRelated: load }`, is not followed.
const BINDING = new RegExp(/\b(?:const|let|var)\s*\{([^}]*)\}/.source + BOUND.source, 'g')

// The composable's result bound to one name, as in `const ctx = useDruxtEntity(props)`.
const RESULT = new RegExp(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/.source + BOUND.source, 'g')

// The component's props bound to one name: `const p = defineProps(druxtEntityProps)`, with or without
// `withDefaults()`, and the first argument of `setup()`.
const PROPS = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]*)?=\s*(?:withDefaults\s*\(\s*)?defineProps\b|\bsetup\s*(?::\s*(?:async\s*)?(?:function\s*)?)?\(\s*([A-Za-z_$][\w$]*)\s*[,:)]/g

// `related` or `loadRelated` as a name of its own, in any use but a call with a quoted name. The quoted name is the
// whole argument: `related('field_' + kind)` is no such call.
const HELPER = /(?<![\w$])(?<!(?<!\.)\.)(?:related|loadRelated)\b(?!\(\s*['"`]\w+['"`]\s*[,)])/g

// Text as spaces. Its length and its line breaks stay, so an index in the result is the same index in the source.
const blank = (text: string): string => text.replace(/\S/g, ' ')

// One step through a script, tried in this order: a comment, a quoted string on one line, a backtick or a brace, or
// code with none of these. Any other slash matches nothing, because it could divide or open a regular expression.
const STEP = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\r\n]|\\.)*'|"(?:[^"\\\r\n]|\\.)*"|[`{}]|[^'"`/{}]+/y

// A template literal's text, up to the backtick that closes it or the `${` that opens an expression.
const LITERAL = /((?:[^`\\$]|\\[\s\S]|\$(?!\{))*)(`|\$\{)/y

/**
 * Blanks what is not code in a script: its comments, and the text of its strings and template literals.
 *
 * A template literal's expressions stay, however deep. From a slash that could open a regular expression, or a quote
 * that does not close on its line, the rest is left as written.
 *
 * @param source - The script.
 * @returns The script, the same length, with spaces for what is not code.
 */
const script = (source: string): string => {
  let code = ''
  // Whether the next step is a template literal's text.
  let literal = false
  // The braces open in the expression being read, and in each expression around the template literal it is in.
  let depth = 0
  const outer: number[] = []
  for (let at = 0; at < source.length;) {
    const step = literal ? LITERAL : STEP
    step.lastIndex = at
    const match = step.exec(source)
    if (!match) return code + source.slice(at)
    const [token, text = '', end = ''] = match
    at += token.length
    if (literal) {
      code += blank(text) + end
      literal = false
      if (end === '${') {
        outer.push(depth)
        depth = 0
      }
    } else if (token === '}' && outer.length && !depth) {
      // The end of a template literal's expression: its text goes on.
      code += token
      depth = outer.pop()!
      literal = true
    } else if (token.startsWith('//') || token.startsWith('/*')) {
      code += blank(token)
    } else if (/^['"]/.test(token)) {
      code += token[0] + blank(token.slice(1, -1)) + token[0]
    } else {
      code += token
      if (token === '`') literal = true
      else if (token === '{') depth++
      else if (token === '}') depth--
    }
  }
  return code
}

// One piece of a single-file component's markup, tried in this order: a comment, an opening tag, a closing tag, an
// interpolation, text, or a `<` or `{` that opens none of these.
//
// - `<!-->` and `<!--->` are whole comments, as a template's parser reads them.
// - A tag is a name, then each attribute after a space or a slash, with a quoted value or none. A tag written any
//   other way matches nothing, so a stray quote or a value with no quotes never hides the code after it.
const PIECE = new RegExp([
  /(?<comment><!--(?:-*>|[\s\S]*?-->))/,
  /<(?<name>[a-z][^\s"'<>/=]*)(?:[\s/]+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*(?<tail>[\s/]*)>/i,
  /<\/(?<closed>[a-z][^\s"'<>/=]*)\s*>/i,
  /(?<mustache>\{\{[\s\S]*?\}\})/,
  /(?<text>[^<{]+)/,
  /[<{]/,
].map((piece) => piece.source).join('|'), 'iy')

// An attribute with a quoted value, in a tag that PIECE matched.
const ATTRIBUTE = /([\s/])([^\s"'<>/=]+)(\s*=\s*)("[^"]*"|'[^']*')/g

// The name of an attribute whose value is text. A directive or one of its shorthands, `:`, `.`, `@` and `#`, has an
// expression for a value. `is` and `ref` name a binding of the script.
const STATIC = /^(?!v-|(?:is|ref)$)[A-Za-z][\w:-]*$/

// The tags inside a template whose content is not markup. A template's parser reads no tag or comment in them.
const RAW = /^(?:script|style|textarea|title)$/i

// The tags that have no closing tag.
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/

/**
 * Blanks what is not code in a single-file component: its comments, the template's own text and the value of each
 * attribute that is text. A script block at the component's root is read by `script()`, unless its `lang` is other
 * than `js` or `ts`.
 *
 * An interpolation, a directive's value and a tag's name stay as written. So does every other block at the root,
 * such as a style block, and the content of a `RAW` tag inside the template.
 *
 * The rest of the component is left as written from the first piece a template's parser could read another way:
 *
 * - A comment, a tag, an interpolation or a block that never closes.
 * - A tag that PIECE does not match.
 * - A closing tag for any tag but the innermost open one.
 * - A template in another language.
 * - A `RAW` tag with a tag in its content, or an interpolation that runs past its closing tag.
 *
 * @param source - The component.
 * @returns The component, the same length, with spaces for what is not code.
 */
const markup = (source: string): string => {
  let code = ''
  // The tags open around the piece being read, outermost first. None is open at the component's root.
  const open: string[] = []
  for (let at = 0; at < source.length;) {
    PIECE.lastIndex = at
    const match = PIECE.exec(source)
    if (!match) break
    const piece = match[0]
    const { comment, name, tail = '', closed, mustache, text } = match.groups!
    let next = at + piece.length
    if (comment !== undefined || text !== undefined) {
      code += blank(piece)
    } else if (mustache !== undefined) {
      code += piece
    } else if (closed !== undefined) {
      if (open.pop() !== closed) break
      code += piece
    } else if (name === undefined) {
      // A `<` or a `{` that is text, unless it opens what never closes.
      if (/^(?:<[a-z/!?]|\{\{)/i.test(source.slice(at, at + 2))) break
      code += piece
    } else if (name === 'template' || (open.length && !RAW.test(name))) {
      if (!open.length && /\slang\s*=/.test(piece)) break
      if (!/\/\s*$/.test(tail) && !VOID.test(name)) open.push(name)
      code += piece.replace(ATTRIBUTE, (all: string, before: string, attribute: string, equals: string, value: string) =>
        STATIC.test(attribute) ? before + attribute + equals + value[0] + blank(value.slice(1, -1)) + value[0] : all)
    } else if (/\/\s*$/.test(tail)) {
      code += piece
    } else {
      // A block at the root, or a `RAW` tag inside the template: its content runs to its own closing tag.
      const end = /^[a-z][\w-]*$/i.test(name) ? new RegExp(`</${name}(?=[\\s>])`, 'gi') : undefined
      if (end) end.lastIndex = next
      const found = end?.exec(source)
      const close = found && /^<\/[^\s>]+\s*>/.exec(source.slice(found.index))?.[0]
      if (!found || !close) break
      const body = source.slice(next, found.index)
      // Inside the template, such content may still have interpolations, each whole and with no tag beside it.
      if (open.length && /<|\{\{/.test(body.replace(/\{\{[\s\S]*?\}\}/g, ''))) break
      const lang = /\slang\s*=\s*["']?([\w-]+)/.exec(piece)?.[1]
      code += piece + (!open.length && name === 'script' && (!lang || lang === 'js' || lang === 'ts') ? script(body) : body) + close
      next = found.index + close.length
    }
    at = next
  }
  // What no step above read is left as written.
  return code + source.slice(code.length)
}

/**
 * A wrapper's source with spaces for what is not code, so a word in a comment or in text is not read as a use.
 *
 * A source that starts with a tag or a comment is a single-file component. Any other is a script. A script with
 * JSX is left as written, because its text could not be told from its code.
 *
 * @param source - The component's source, a single-file component or a script.
 * @returns The source, the same length, with spaces for what is not code.
 */
const codeOf = (source: string): string => {
  if (source.trimStart().startsWith('<')) return markup(source)
  return /<\/|\/>/.test(source) ? source : script(source)
}

/**
 * Finds the fields a wrapper component's source reads from its entity, for `query.schema: 'auto'`.
 *
 * A wrapper yields a field list only when every mention of its entity is a direct field read.
 *
 * - A mention is `entity`, `props.entity`, `model`, `attributes`, `relationships` or `$props`. The props can have
 *   another name, by `const p = defineProps(…)` or `setup(p)`.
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
 * A renamed `related` or `loadRelated`, as in `{ loadRelated: load }`, reads every field. So does either one used in
 * any way but a call with a quoted name, as in `const targets = related`.
 *
 * The composable's result bound to one name, as in `const ctx = useDruxtEntity(props)`, is followed as its bindings
 * are. `ctx.entity.value.attributes.title` is a direct read. Any use of `ctx` but its fields, a quoted `related()` or
 * `loadRelated()` call, and its members that hold no field reads every field. So does a rest binding, `{ ...rest }`.
 *
 * A call of the composable that neither kind of binding follows reads every field. Examples are a call that a
 * function wraps, as in `reactive(useDruxtEntity(props))`, and a call with a chain on its result. A call with a type
 * argument, as in `useDruxtEntity<NodeRecipe>(props)`, is read as any other call is.
 *
 * A call of the composable, and a use of `related` or `loadRelated`, count only where the source is code. A comment
 * is not code. Nor is the text of a string, the template's own text, or the value of an attribute with no directive.
 * Where the scan cannot tell code from text, the source counts as code:
 *
 * - A script with JSX.
 * - A script from its first slash outside a comment or a string, which could open a regular expression.
 * - A template in a language other than HTML.
 * - A component from the first tag the scan cannot read, such as one with an attribute value that has no quotes, or
 *   one that never closes.
 * - The content of a `<title>` or a `<textarea>` in the template.
 *
 * A mention of the entity counts wherever it is written, in a comment too.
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
  // A call of the composable that no binding follows could read any field. Such a call is one a function wraps, one
  // assigned after its declaration, one that is returned or one with a chain on its result. The calls and their
  // bindings are read in the code alone, where a comment between a call and its chain hides neither.
  let code = codeOf(source)
  const followed = new Set([...code.matchAll(BINDING), ...code.matchAll(RESULT)].map((match) => match.index + match[0].length))
  for (const match of code.matchAll(CALL)) {
    if (!followed.has(match.index + match[0].length)) return '*'
  }
  // A result that a comment binds is followed as the code's own are, because a mention counts in a comment too.
  for (const name of new Set([...source.matchAll(RESULT), ...code.matchAll(RESULT)].map((match) => match[1]!))) {
    const own = name.replaceAll('$', '\\$')
    // The result as a name of its own. The dots of a spread do not make it a property.
    const result = `(?<![\\w$])(?<!(?<!\\.)\\.)${own}`
    // `ctx.entity` and `ctx.model` are read as the composable's own bindings are.
    source = source.replace(new RegExp(`${result}\\??\\.(?=(?:entity|model)\\b)`, 'g'), '')
    // Any other use of the result, but its fields, a quoted relationship call and the members that hold no field,
    // could read any field.
    const other = new RegExp(`${result}(?<!\\b(?:const|let|var)\\s+${own})(?![\\w$])(?!\\??\\.(?:fields|schema|langcode|classes|headings)\\b|\\??\\.(?:related|loadRelated)\\()`)
    if (other.test(source)) return '*'
  }
  // Props bound to a name such as `p` are read as `props` is, so `p.entity` is a mention of the entity.
  for (const name of new Set([...source.matchAll(PROPS)].map((match) => (match[1] ?? match[2])!))) {
    if (name !== 'props') source = source.replace(new RegExp(`(?<![\\w$])(?<!(?<!\\.)\\.)${name.replaceAll('$', '\\$')}(?=\\??\\.entity\\b)`, 'g'), 'props')
  }
  // A relationship read by a computed name could be any field. So could one read by a name with a quoted part.
  if (/\b(?:loadRelated|related)\(\s*(?!['"`]\w+['"`]\s*[,)])/.test(source)) return '*'
  // The spans every mention must fall in: the direct reads, and the composable's plain bindings.
  const covered: Array<[number, number]> = []
  const fields = new Set<string>()
  for (const match of source.matchAll(READ)) {
    covered.push([match.index, match.index + match[0].length])
    fields.add((match[1] ?? match[2])!)
  }
  // Whether a binding gives the wrapper `related` or `loadRelated` under its own name.
  let helpers = false
  // The result's own name is gone from its reads, and the props have one name, so the code is read again: an index in it is one in the source.
  code = codeOf(source)
  // A binding that a comment holds is followed as the code's own are, so a mention inside it is still accounted for.
  for (const match of [...source.matchAll(BINDING), ...code.matchAll(BINDING)]) {
    // The binding's keys as written, with any quoted key.
    const from = match.index + match[0].indexOf('{') + 1
    const keys = source.slice(from, from + match[1]!.length)
    // A key that is renamed, quoted or not, a computed key and a rest binding are not followed. A comment can stand
    // between a key and its colon, so the keys are read without their comments.
    const bare = keys.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
    if (/\b(?:entity|model|related|loadRelated)['"`]?\s*:|\.\.\.|\[/.test(bare)) return '*'
    covered.push([match.index, match.index + match[0].length])
    helpers ||= /\b(?:related|loadRelated)\b/.test(keys)
  }
  // A bound `related` or `loadRelated` in any use but a call with a quoted name, such as an alias, could read any
  // field. It is checked as a mention is, wherever the word is code.
  const uses = helpers ? [...source.matchAll(HELPER)].filter((match) => code.startsWith(match[0], match.index)) : []
  for (const match of [...source.matchAll(MENTION), ...uses]) {
    const at = match.index
    if (!covered.some(([from, to]) => at >= from && at < to)) return '*'
  }
  const named: Array<[RegExp, (name: string) => string]> = [
    // `<DruxtField field="name">`.
    [/<DruxtField\b[^>]*\sfield=["']([a-z_]\w*)["']/gi, (name) => name],
    // A slot named by a field, `#field_tags` or `v-slot:field-tags`.
    [/(?:#|v-slot:)(field[_-][\w-]+)/g, (name) => name.replaceAll('-', '_')],
    // `fields.name`, `fields.value.name`, as a useDruxtEntity() destructure reads it. A bare `fields.value` is the
    // computed ref's own property, and names no field.
    [/\bfields(?:\.value\??\.|\??\.(?!value\b))([a-z_]\w*)/gi, (name) => name],
    // `related('name')` and `loadRelated('name')`.
    [/\b(?:loadRelated|related)\(\s*['"`]([a-z_]\w*)['"`]/gi, (name) => name],
  ]
  for (const [pattern, map] of named) {
    for (const match of source.matchAll(pattern)) fields.add(map(match[1]!))
  }
  return [...fields].sort()
}
