import type { DruxtBlockIndex } from '../runtime/server/placements'

/**
 * Writes the build's read of the placements as the source of `#druxt/blocks`.
 *
 * The map of placements is parsed from text, because an object literal takes a key named `__proto__` as its prototype.
 *
 * @param index - The themes the site serves, and the theme of each of their placements.
 * @returns The module's source.
 *
 * @example @lang ts
 * blocksFile({ themes: ['umami'], blocks: { umami_content: 'umami' } })
 */
export const blocksFile = ({ themes, blocks }: DruxtBlockIndex): string => [
  `export const themes = ${JSON.stringify(themes)}`,
  `export const blocks = JSON.parse(${JSON.stringify(JSON.stringify(blocks))})`,
  '',
].join('\n')
