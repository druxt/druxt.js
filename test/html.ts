// Reads rendered markup as text, for the checks in test/nuxt and test/standalone.

/** Removes each stretch of a text from an `open` to the next `close`. An `open` with no `close` after it stays. */
const without = (text: string, open: string, close: string): string => {
  let out = ''
  let at = 0
  for (;;) {
    const start = text.indexOf(open, at)
    const end = start < 0 ? -1 : text.indexOf(close, start + open.length)
    if (end < 0) return out + text.slice(at)
    out += text.slice(at, start)
    at = end + close.length
  }
}

/**
 * Markup without its comments, such as the ones Vue puts around a fragment.
 *
 * @param html - The rendered markup.
 */
export const withoutComments = (html: string): string => without(html, '<!--', '-->')

/**
 * Markup's text, without its comments and tags.
 *
 * @param html - The rendered markup.
 */
export const textOf = (html: string): string => without(withoutComments(html), '<', '>').trim()
