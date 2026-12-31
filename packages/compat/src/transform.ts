import type { NodeTransform } from '@vue/compiler-core'
import { NodeTypes } from '@vue/compiler-core'
import { isDruxtModuleTag as isDruxtTag } from './runtime/utils/modules'

/** How many rewrites the transforms made in each file. */
export interface TemplateRewrites { files: Record<string, number> }

export { rewriteVText } from './v-text'

/**
 * Creates the Vue compiler transform for 1.x templates.
 *
 * On a Druxt module tag, it rewrites `:value` to `:modelValue`, and `@input` to `@update:modelValue`. `v-model`
 * needs no rewrite, because Vue 3 compiles it to that pair.
 *
 * @param rewrites - Where the count of rewrites in each file is kept, for the summary at server start.
 * @returns The node transform.
 *
 * @example <caption>Rewritten</caption> @lang vue
 * <DruxtEntity :value="entity" @input="onChange" />
 * <!-- compiles as --> <DruxtEntity :modelValue="entity" @update:modelValue="onChange" />
 */
export const createCompatTransform = (rewrites: TemplateRewrites = { files: {} }): NodeTransform => {
  // The client build and the server build both compile the file. Each rewrite is counted once.
  const seen = new Set<string>()
  return (node, context) => {
    if (node.type !== NodeTypes.ELEMENT || !isDruxtTag(node.tag)) return
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.DIRECTIVE || !prop.arg || prop.arg.type !== NodeTypes.SIMPLE_EXPRESSION || !prop.arg.isStatic) continue
      const renamed = prop.name === 'bind' && prop.arg.content === 'value'
        ? 'modelValue'
        : prop.name === 'on' && prop.arg.content === 'input' ? 'update:modelValue' : undefined
      if (!renamed) continue
      prop.arg.content = renamed

      const file = context.filename || '(template)'
      const key = `${file}:${prop.loc.start.offset}`
      if (seen.has(key)) continue
      seen.add(key)
      rewrites.files[file] = (rewrites.files[file] || 0) + 1
    }
  }
}
