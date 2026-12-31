import { baseParse } from '@vue/compiler-core'
import type { ElementNode, TemplateChildNode } from '@vue/compiler-core'

/** The type of an element in the compiler's tree. The compiler's own enum is not in its types as a value. */
const ELEMENT = 1

/** Tells whether a node of the compiler's tree is an element. */
export const isElement = (node: TemplateChildNode): node is ElementNode => (node.type as number) === ELEMENT

/**
 * Parses a single-file component into its blocks, as Vue's compiler does.
 *
 * A block's own text, such as a script's, is one text node. A mistake in the source is left for the compiler to
 * report.
 *
 * @param source - The single-file component's source.
 * @returns The blocks, in the order of the source. Each node has its place in the source.
 */
export const parseBlocks = (source: string): ElementNode[] =>
  baseParse(source, { parseMode: 'sfc', onError: () => {} }).children.filter(isElement)
