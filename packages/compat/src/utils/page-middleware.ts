// The `middleware` option of a 1.x page.
//
// Nuxt 2 read a page's route middleware from its component options. Nuxt 4 reads it from `definePageMeta()`, and
// ignores the option. So the option is read here, from the page's source.
import { parseBlocks } from './sfc'

/** What a slash can follow for it to start an expression, where after a value it divides. */
const BEFORE_REGEXP = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\breturn)\s*$/

/** Finds where a string, a template literal, a comment or a regular expression ends, or undefined for other code. */
const endOf = (code: string, at: number): number | undefined => {
  const char = code[at]
  const after = (end: number, length = 1): number => (end === -1 ? code.length : end + length)
  if (char === '\'' || char === '"') {
    let end = at + 1
    while (end < code.length && code[end] !== char) end += code[end] === '\\' ? 2 : 1
    return Math.min(end + 1, code.length)
  }
  if (char === '`') {
    let end = at + 1
    while (end < code.length && code[end] !== '`') {
      if (code[end] === '\\') end += 2
      else if (code.startsWith('${', end)) end = closeOf(code, end + 1)
      else end += 1
    }
    return Math.min(end + 1, code.length)
  }
  if (char !== '/') return undefined
  if (code[at + 1] === '/') return after(code.indexOf('\n', at), 0)
  if (code[at + 1] === '*') return after(code.indexOf('*/', at + 2), 2)
  if (!BEFORE_REGEXP.test(code.slice(Math.max(0, at - 40), at))) return undefined
  let end = at + 1
  let list = false
  while (end < code.length && code[end] !== '\n' && (list || code[end] !== '/')) {
    if (code[end] === '\\') end += 1
    else if (code[end] === '[') list = true
    else if (code[end] === ']') list = false
    end += 1
  }
  return Math.min(end + 1, code.length)
}

/** Finds the end of what a bracket opens, past any bracket in a string or a comment. */
const closeOf = (code: string, at: number): number => {
  let depth = 0
  let index = at
  while (index < code.length) {
    const end = endOf(code, index)
    if (end !== undefined) {
      index = end
      continue
    }
    if ('{[('.includes(code[index]!)) depth += 1
    else if ('}])'.includes(code[index]!)) depth -= 1
    index += 1
    if (!depth) return index
  }
  return code.length
}

/** Splits what an object or a list has between its brackets at its own commas. Comments are left out. */
const entriesOf = (code: string): string[] => {
  const entries = ['']
  let index = 1
  while (index < code.length - 1) {
    const end = endOf(code, index) ?? ('{[('.includes(code[index]!) ? closeOf(code, index) : index + 1)
    const part = code.slice(index, end)
    if (part === ',') entries.push('')
    else if (!/^\/[/*]/.test(part)) entries[entries.length - 1] += part
    index = end
  }
  return entries.map((entry) => entry.trim())
}

/** Finds the object that a script exports by default, given as it is or to a function such as `defineComponent()`. */
const defaultExport = (code: string): string | undefined => {
  let index = 0
  while (index < code.length) {
    const end = endOf(code, index)
    if (end !== undefined) {
      index = end
      continue
    }
    const found = code[index] === 'e' && /^export\s+default\s+(?:[\w$.]+\s*\(\s*)?(?=\{)/.exec(code.slice(index, index + 200))
    if (found && !/[\w$.]/.test(code[index - 1] || '')) return code.slice(index + found[0].length, closeOf(code, index + found[0].length))
    index += 1
  }
  return undefined
}

/** Gets the text of a string literal, or undefined for any other code. */
const textOf = (code: string): string | undefined => /^(['"`])([^'"`\\$]*)\1$/.exec(code)?.[2]

/**
 * Reads the names in the `middleware` option of a page's component.
 *
 * A name is a string, given alone or in a list. A function is no name, and is left out.
 *
 * @param source - The page's source.
 * @param file - The page's file. A `.vue` file's `<script>` is read, and any other file whole.
 * @returns The names, and whether the option has a value that is known only as the page runs.
 */
export const pageMiddleware = (source: string, file: string): { names: string[], unread: boolean } => {
  const none = { names: [], unread: false }
  if (!source.includes('middleware')) return none
  const script = file.endsWith('.vue')
    ? parseBlocks(source).find(({ tag, props }) => tag === 'script' && !props.some(({ name }) => name === 'setup'))?.children[0]?.loc.source
    : source
  const component = script && defaultExport(script)
  if (!component) return none

  // A method, as in `middleware() {}`, has neither a colon nor the name alone.
  const entry = entriesOf(component).find((entry) => /^(['"]?)middleware\1\s*(?::|$)/.test(entry))
  if (entry === undefined) return none
  const value = entry.replace(/^[^:]*:?\s*/, '')
  const values = value.startsWith('[') && closeOf(value, 0) === value.length ? entriesOf(value).filter(Boolean) : [value]
  const names = values.map(textOf).filter((name) => name !== undefined)
  const isFunction = (code: string): boolean => /^(?:async\b\s*)?(?:function\b|\(|[\w$]+\s*=>)/.test(code)
  return { names, unread: values.some((code) => textOf(code) === undefined && !isFunction(code)) }
}
