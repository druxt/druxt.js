import { $fetch } from '@nuxt/test-utils/e2e'
import { page, readPayload } from './payload'

/** A placement, as the blocks module's route serves it. */
interface Placement { id: string, attributes: { drupal_internal__id: string, plugin: string, region: string } }

/** The bundled wrapper a placement's plugin resolves to: `DruxtBlock` and the base plugin id in Pascal case. */
export const bundledWrapper = (plugin: string): string => `DruxtBlock${plugin.split(':')[0]!.split('_').map((part) => part[0]!.toUpperCase() + part.slice(1)).join('')}`

/** The theme's placements under a prefix, from the module's own route. */
export const placements = async (prefix: string): Promise<Placement[]> => $fetch<Placement[]>(`/api/_druxt/blocks/umami/${prefix}`)

/** One placed block on a rendered page: its region, its plugin, the wrapper the server resolved and what it rendered. */
export interface Placed {
  id: string
  region: string
  plugin: string
  wrapper: string | undefined
  /** The block element's text, `<element>` when it holds elements and no text, `''` when empty, null with no element. */
  rendered: string | null
}

/**
 * Every block the server placed on a page, region by region, in order: the regions' payload names the blocks each
 * showed, the blocks' payload the wrapper each resolved, and the page the element each rendered.
 *
 * @param html - The server-rendered page.
 * @param prefix - The page's language prefix.
 */
export const placed = async (html: string, prefix: string): Promise<Placed[]> => {
  const byId = new Map((await placements(prefix)).map((placement) => [placement.attributes.drupal_internal__id, placement]))
  const data = readPayload(html).data as Record<string, { is?: string, state?: { blocks?: string[] } }>
  const regions = Object.entries(data).filter(([key]) => key.startsWith('druxt:DruxtBlockRegion:'))
  // Each block's data is keyed by its uuid, the third of its inputs.
  const blocks = new Map(Object.entries(data).filter(([key]) => key.startsWith('druxt:DruxtBlock:'))
    .map(([key, value]) => [(JSON.parse(/:(\[.*\]):/.exec(key)![1]!) as unknown[])[2] as string, value.is]))
  // Each region's block elements, outermost only, in the region's order. The app names each region on the element around
  // it, so a block the app renders outside any region is never taken for a region's.
  const document = page(html)
  const elements = new Map<string, Element[]>()
  const elementsOf = (region: string): Element[] => {
    if (!elements.has(region)) elements.set(region, ([...document.querySelectorAll(`[data-region="${region}"] .druxt-block`)] as unknown as Element[]).filter((element) => !element.parentElement?.closest('.druxt-block')))
    return elements.get(region)!
  }
  return regions.flatMap(([, region]) => region.state!.blocks!).map((id) => {
    const placement = byId.get(id)!
    const { plugin, region } = placement.attributes
    // A block that renders nothing has no element: the next element is another plugin's.
    const own = `druxt-block--${plugin.split(':')[0]!.replaceAll('_', '-')}`
    const left = elementsOf(region)
    const element = left[0]?.classList.contains(own) ? left.shift() : undefined
    const text = element?.textContent?.replace(/\s+/g, ' ').trim()
    return {
      id,
      region,
      plugin,
      wrapper: blocks.get(placement.id),
      rendered: element ? text || (element.children.length ? '<element>' : '') : null,
    }
  })
}
