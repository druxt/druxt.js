import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import type { DruxtDevtoolsBlock } from '../types'

// The sections modules added through `useDruxtDevtools()`, and the page clock for their events.
//
// This file is internal. No public entry point exports it, so core's public types never name the optional
// `@druxt/devtools` package.

/** A module section's label and data provider. */
export type SectionProvider = { label: string, provider: () => DruxtDevtoolsBlock[] }

// The sections modules added, by id. They are read again on each refresh. The map is created on first use.
let providers: Map<string, SectionProvider> | undefined
// The page's start on the browser's clock, for the timeline's events.
let origin = 0

/**
 * Sets where the page started on the browser's clock, for the timeline's events.
 *
 * Core's development plugin calls it on each navigation.
 *
 * @param value - The page's start, from `performance.now()`.
 * @internal
 */
export const setDevtoolsOrigin = (value: number): void => {
  origin = value
}

/** Reads a section's data and shows it. A provider that throws shows its error in place of its data. */
export const showSection = (channel: DruxtDevtoolsChannel, id: string, { label, provider }: SectionProvider): void => {
  let blocks: DruxtDevtoolsBlock[]
  try {
    // The channel copies a section through JSON. Data that can't be copied, such as an object that holds itself, is
    // this section's error. It would otherwise throw out of whoever told the channel, core's plugin among them. The
    // channel gets the copy made here, as data can give other JSON the next time it is read.
    blocks = JSON.parse(JSON.stringify(provider())) as DruxtDevtoolsBlock[]
  } catch (error) {
    blocks = [{ type: 'pairs', items: { error: (error as Error)?.message || String(error) } }]
  }
  channel.emit({ type: 'section', section: { id, label, blocks } })
}

/**
 * Reads every module section's data again.
 *
 * Core's development plugin calls it on each page, and as modules report.
 *
 * @param channel - The development tools' channel.
 * @internal
 */
export const refreshDevtoolsSections = (channel: DruxtDevtoolsChannel): void => {
  for (const [id, entry] of providers || []) showSection(channel, id, entry)
}

/** The module sections, by id. Only in development, in the browser. */
export const sectionProviders = (): Map<string, SectionProvider> => (providers ||= new Map())

/**
 * A moment on the page's clock, in milliseconds, for a timeline event.
 *
 * A moment before the page's start is the start: an event can be reported before core's plugin knows the start.
 *
 * @param at - The moment on the browser's clock, from `performance.now()`. Now, by default.
 */
export const devtoolsTime = (at = performance.now()): number => Math.max(0, at - origin)
