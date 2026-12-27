/** The parts of a component's definition that 1.x read from a wrapper. Its `extends` and `mixins` are definitions too. */
interface Definition {
  extends?: Definition
  mixins?: Definition[]
  props?: unknown
  druxt?: Record<string, unknown>
  __asyncLoader?: () => Promise<Definition & { default?: Definition }>
}

/** A wrapper's `druxt` settings and the props it declares, as 1.x's `getWrapperData()` gave them. */
export interface LegacyWrapperData {
  druxt: Record<string, unknown>
  props: Record<string, unknown>
}

/** A definition's settings and props, over those of what it extends and mixes in. */
const merged = (definition: Definition = {}): LegacyWrapperData => {
  const parents = [definition.extends, ...(definition.mixins || [])].filter((parent): parent is Definition => !!parent).map(merged)
  const props = Array.isArray(definition.props)
    ? Object.fromEntries((definition.props as string[]).map((key) => [key, {}]))
    : { ...(definition.props as Record<string, unknown> | undefined) }
  return {
    druxt: Object.assign({}, ...parents.map((parent) => parent.druxt), definition.druxt),
    props: Object.assign({}, ...parents.map((parent) => parent.props), props),
  }
}

/**
 * Reads a registered wrapper's `druxt` settings and declared props.
 *
 * A component that Nuxt registered lazily is loaded first. A name with no component gives empty settings and props.
 *
 * @param registered - The registered component, if any.
 * @returns The wrapper's settings and props.
 */
export const readWrapperData = async (registered: unknown): Promise<LegacyWrapperData> => {
  let definition = registered as Definition | undefined
  if (!definition) return { druxt: {}, props: {} }
  if (typeof definition.__asyncLoader === 'function') {
    const loaded = await definition.__asyncLoader()
    definition = loaded.default || loaded
  }
  return merged(definition)
}
