// The text of a Markdown table cell, for the pages the docs scripts write.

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
