import { h } from 'vue'
import type { VNodeChild } from 'vue'
import { useDruxtClasses } from '@druxt/core/runtime'
import type { DruxtBlockPlacement } from '../types'

/**
 * Gets the label a placement shows.
 *
 * It is the placement's `label`, when its `label_display` is `visible`. Drupal stores `visible` for a label that
 * shows, and `0` for a hidden label.
 *
 * @param block - The placement.
 * @returns The label, or undefined when the placement shows none.
 */
export const visibleLabel = (block?: DruxtBlockPlacement): string | undefined => {
  const settings = block?.attributes.settings
  return settings?.label_display === 'visible' && typeof settings.label === 'string' && settings.label ? settings.label : undefined
}

/**
 * Puts a placement's visible label before a bundled wrapper's content.
 *
 * The label renders as `h2.druxt-block__label`, as Drupal renders a block's title. Content that is null or undefined
 * gets no label.
 *
 * Call it in `setup()`, and call the function it returns at render.
 *
 * @returns A function that takes the placement and the content, and returns the content with the label before it.
 *
 * @example @lang ts
 * const labelled = useDruxtBlockLabel()
 * return () => labelled(props.block, h('p', 'Content'))
 */
export const useDruxtBlockLabel = () => {
  const classes = useDruxtClasses()
  return (block: DruxtBlockPlacement | undefined, content: VNodeChild): VNodeChild => {
    const label = visibleLabel(block)
    if (!label || content === null || content === undefined) return content
    const names = classes({ element: 'block', part: 'label' })
    return [h('h2', names.length ? { class: names } : {}, label), ...(Array.isArray(content) ? content : [content])]
  }
}
