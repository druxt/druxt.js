// The transform of `v-text` on a component.
//
// Vue 2 let `v-text` on a component set the text of what the component rendered. A 1.x theme used it, as in
// `<NuxtLink v-text="label" />`. Vue 3 does not render it. So the directive becomes the component's default slot:
// `<NuxtLink>{{ label }}</NuxtLink>`.
//
// The transform works on the template's source, not on the compiler's tree. The server compiler copies a component's
// children before a node transform runs, for the slot's vnode branch. A child that a transform adds would reach only
// the server branch.
//
// A component tag starts with a capital letter, or has a hyphen. The tag is self-closing, or it is a pair with
// nothing inside, because `v-text` leaves no room for children.

/** A tag's attributes, each with or without a value. */
const ATTRS = String.raw`((?:\s+[^<>\s=]+(?:=(?:"[^"]*"|'[^']*'|[^\s"'<>=]+))?)*)`

/** A self-closing component tag. */
const SELF_CLOSING = new RegExp(String.raw`<([A-Z][\w.]*|[a-z]\w*-[\w-]+)${ATTRS}\s*/>`, 'g')

/** A component's opening and closing tags, with only white space between them. */
const PAIRED_EMPTY = new RegExp(String.raw`<([A-Z][\w.]*|[a-z]\w*-[\w-]+)${ATTRS}\s*>\s*</\1\s*>`, 'g')

/**
 * A `v-text` attribute, with the white space before it.
 *
 * It starts only where the white space does, so a long run of white space is read once, not once from each character.
 */
const V_TEXT = /(?<!\s)(\s+)v-text=(?:"([^"]*)"|'([^']*)'|([^\s"'<>=]+))/

/** Rewrites one tag. It returns undefined when the tag has no `v-text`. */
const rewriteTag = (tag: string, attrs: string): string | undefined => {
  const match = attrs.match(V_TEXT)
  if (!match) return undefined
  const expression = (match[2] ?? match[3] ?? match[4] ?? '').trim()

  // A newline before the attribute is kept, so the lines that follow keep their numbers.
  const rest = attrs.replace(V_TEXT, (_whole, whitespace: string) => (whitespace.includes('\n') ? '\n' : ''))
  return `<${tag}${rest}>{{ ${expression} }}</${tag}>`
}

/** How the opening tag of a template block starts. */
const OPEN = '<template'

/**
 * Finds where the template block of a single-file component starts and ends in the source.
 *
 * It is a scan, not an expression, so its time is in proportion to the length of the source.
 */
const templateBlock = (source: string): [number, number] | undefined => {
  let open = source.indexOf(OPEN)
  // Another tag can start with the name, such as `<template-note>`.
  while (open !== -1 && !/[\s>]/.test(source.charAt(open + OPEN.length))) open = source.indexOf(OPEN, open + OPEN.length)
  if (open === -1) return undefined
  // With no `>` after this tag, no later tag has one either.
  const start = source.indexOf('>', open) + 1
  const close = source.lastIndexOf('</template>')
  return start && close > open ? [start, close] : undefined
}

/**
 * Rewrites each `v-text` on a component, in the template of a single-file component.
 *
 * @param source - The single-file component's source.
 * @returns The source after the transform as `code`, and how many directives were rewritten as `count`.
 */
export const rewriteVText = (source: string): { code: string, count: number } => {
  const block = templateBlock(source)
  if (!block) return { code: source, count: 0 }

  let count = 0
  const replace = (whole: string, tag: string, attrs: string): string => {
    const rewritten = rewriteTag(tag, attrs)
    if (rewritten === undefined) return whole
    count += 1
    return rewritten
  }

  const [start, end] = block
  const template = source.slice(start, end).replace(SELF_CLOSING, replace).replace(PAIRED_EMPTY, replace)
  return { code: source.slice(0, start) + template + source.slice(end), count }
}
