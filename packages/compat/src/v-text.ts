// The transform of `v-text` on a component.
//
// Vue 2 let `v-text` on a component set the text of what the component rendered. A 1.x theme used it, as in
// `<NuxtLink v-text="label" />`. Vue 3 does not render it. So the directive becomes the component's default slot:
// `<NuxtLink>{{ label }}</NuxtLink>`.
//
// The transform works on the template's source, not on the compiler's tree. The server compiler copies a component's
// children before a node transform runs, for the slot's vnode branch. A child that a transform adds would reach only
// the server branch. The source is parsed as the compiler parses it, to find the tags and the directives.
//
// The tag is self-closing, or it is a pair with nothing inside, because `v-text` leaves no room for children.
import type { DirectiveNode, ElementNode } from '@vue/compiler-core'
import { isElement, parseBlocks } from './utils/sfc'

/** The tag of a component. It starts with a capital letter, or has a hyphen. */
const COMPONENT = /^(?:[A-Z][\w.]*|[a-z]\w*-[\w-]+)$/

/** Rewrites one component's tag. It returns undefined when the tag has no `v-text`, or has children. */
const rewriteTag = (source: string, node: ElementNode): string | undefined => {
  if (!COMPONENT.test(node.tag)) return undefined
  const directive = node.props.find((prop) => 'rawName' in prop && prop.rawName === 'v-text') as DirectiveNode | undefined
  if (!directive?.exp || node.children.some((child) => !('content' in child) || typeof child.content !== 'string' || child.content.trim())) return undefined

  // The end of the opening tag, without its `>` or its `/>`.
  const start = node.loc.start.offset
  let opening = source.slice(start, node.loc.end.offset)
  if (node.isSelfClosing) {
    opening = opening.slice(0, -2)
  } else {
    // A tag that is never closed is left for the compiler to report.
    const close = opening.lastIndexOf(`</${node.tag}`)
    if (close === -1) return undefined
    opening = opening.slice(0, close).trimEnd().slice(0, -1)
  }

  // A newline before the attribute is kept, so the lines that follow keep their numbers.
  const before = opening.slice(0, directive.loc.start.offset - start)
  const after = opening.slice(directive.loc.end.offset - start).trimEnd()
  const kept = before.trimEnd()
  const newline = before.slice(kept.length).includes('\n') ? '\n' : ''
  return `${kept}${newline}${after}>{{ ${directive.exp.loc.source.trim()} }}</${node.tag}>`
}

/**
 * Rewrites each `v-text` on a component, in the template of a single-file component.
 *
 * @param source - The single-file component's source.
 * @returns The source after the transform as `code`, and how many directives were rewritten as `count`.
 */
export const rewriteVText = (source: string): { code: string, count: number } => {
  const template = parseBlocks(source).find(({ tag }) => tag === 'template')
  const pieces: string[] = []
  let count = 0
  let end = 0
  // Read in the order of the source. Each tag that is rewritten has no element inside it.
  const nodes = template ? [template] : []
  while (nodes.length) {
    const node = nodes.pop()!
    const rewritten = rewriteTag(source, node)
    if (rewritten === undefined) {
      nodes.push(...node.children.filter(isElement).reverse())
      continue
    }
    pieces.push(source.slice(end, node.loc.start.offset), rewritten)
    end = node.loc.end.offset
    count += 1
  }
  return count ? { code: pieces.join('') + source.slice(end), count } : { code: source, count }
}
