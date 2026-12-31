// The text of a Markdown table cell, for the pages the docs scripts write, and the code in a page.

// A fence ends at a line with the character it starts with, at least as many times. A shorter one is a line in it.
const FENCE = '^(?:(`{3,})[^`\\n]*\\n(?:[\\s\\S]*?\\n)??\\1`*|(~{3,})(?!~)[^\\n]*\\n(?:[\\s\\S]*?\\n)??\\2~*)[ \\t]*$'

/**
 * Removes a page's fenced code.
 *
 * @param {string} text - The page's Markdown.
 * @returns {string} The Markdown without it. Code spans stay.
 */
export const withoutFences = (text) => text.replace(new RegExp(FENCE, 'gm'), '')

/**
 * Rewrites a page's Markdown outside its fenced code and code spans.
 *
 * @param {string} text - The page's Markdown.
 * @param {(prose: string) => string} rewrite - Gives the text to have in place of each part that is not code.
 * @returns {string} The Markdown, with its code as it was.
 */
export const mapProse = (text, rewrite) => {
  const parts = []
  let at = 0
  for (const code of text.matchAll(new RegExp(`${FENCE}|\`[^\`\\n]*\``, 'gm'))) {
    parts.push(rewrite(text.slice(at, code.index)), code[0])
    at = code.index + code[0].length
  }
  return [...parts, rewrite(text.slice(at))].join('')
}

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()

// A code span shows a backslash as it is, so only its pipes are escaped, which would end the cell. The backslashes
// right before a pipe are doubled: a table reads them as escapes, and an odd one would leave the pipe to end the cell.
const escapeSpan = (text) => text.replace(/(\\*)\|/g, (_, backslashes) => `${backslashes}${backslashes}\\|`)

/**
 * Escapes text for a table cell, on one line.
 *
 * A backslash and a pipe each show as they are. A code span in the text stays one.
 *
 * @param {unknown} text - The text. Nothing is an empty cell.
 * @returns {string} The cell.
 */
export const cell = (text) => oneLine(text)
  .split(/(`[^`]*`)/)
  .map((part, i) => i % 2 ? escapeSpan(part) : part.replace(/\\/g, '\\\\').replace(/\|/g, '\\|'))
  .join('')

/**
 * Writes text as a code span for a table cell, on one line.
 *
 * @param {unknown} text - The text. A backtick becomes a single quote, because it would end the span.
 * @returns {string} The code span, or an empty string for no text.
 */
export const codeCell = (text) => (text ? `\`${escapeSpan(oneLine(text)).replace(/`/g, "'")}\`` : '')
