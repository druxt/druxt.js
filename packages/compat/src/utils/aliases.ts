/** The 1.x package names a site imports. Compat answers each with the alias file of the same name. */
export const LEGACY_PACKAGES = ['druxt', 'druxt-blocks', 'druxt-breadcrumb', 'druxt-entity', 'druxt-menu', 'druxt-router', 'druxt-schema', 'druxt-site', 'druxt-views'] as const

/**
 * The components a 1.x site imports by a deep path.
 *
 * The path is `<package>/dist/components/<Name>.vue` or `<package>/components/<Name>.vue`. A block's default is in
 * the `blocks` folder below it, as in `druxt-menu/dist/components/blocks/DruxtBlockSystemMenuBlock.vue`.
 */
export const LEGACY_COMPONENTS = ['Druxt', 'DruxtDebug', 'DruxtModule', 'DruxtWrapper', 'DruxtEntity', 'DruxtEntityForm', 'DruxtEntityFormButtons', 'DruxtField', 'DruxtRouterEntity', 'DruxtBlock', 'DruxtBlockRegion', 'DruxtBreadcrumb', 'DruxtMenu', 'DruxtRouter', 'DruxtSite', 'DruxtView', 'DruxtMenuItem', 'DruxtBlockSystemMenuBlock', 'DruxtBlockBlockContent', 'DruxtBlockPageTitleBlock', 'DruxtBlockSystemMainBlock'] as const

/** The 2.x package of each component, and its path below the package's `runtime/components/`. */
const COMPONENT_FILES: Readonly<Record<Exclude<(typeof LEGACY_COMPONENTS)[number], 'DruxtModule'>, readonly [name: string, file?: string]>> = {
  Druxt: ['core'],
  DruxtDebug: ['core'],
  DruxtWrapper: ['core'],
  DruxtEntity: ['entity'],
  DruxtEntityForm: ['entity'],
  DruxtEntityFormButtons: ['entity'],
  DruxtField: ['entity'],
  DruxtRouterEntity: ['entity'],
  DruxtBlock: ['blocks'],
  DruxtBlockRegion: ['blocks'],
  DruxtBlockSystemMenuBlock: ['blocks', 'blocks/DruxtBlockSystemMenuBlock'],
  DruxtBlockBlockContent: ['blocks', 'blocks/DruxtBlockBlockContent'],
  DruxtBlockPageTitleBlock: ['blocks', 'blocks/DruxtBlockPageTitleBlock'],
  DruxtBlockSystemMainBlock: ['blocks', 'blocks/DruxtBlockSystemMainBlock'],
  DruxtBreadcrumb: ['breadcrumb'],
  DruxtMenu: ['menu'],
  DruxtMenuItem: ['menu'],
  DruxtRouter: ['router'],
  DruxtSite: ['site'],
  DruxtView: ['views'],
}

/**
 * Gets the 2.x file of a component that a 1.x site imports by a deep path.
 *
 * @param name - The component's name.
 * @returns The package whose runtime has it, and its path beside that runtime's index. It is undefined for
 * `DruxtModule`, which compat has itself, and for any other name.
 */
export const componentFile = (name: string): { runtime: string, file: string } | undefined => {
  if (!Object.hasOwn(COMPONENT_FILES, name)) return undefined
  const [owner, file = name] = COMPONENT_FILES[name as keyof typeof COMPONENT_FILES]
  return { runtime: `@druxt/${owner}/runtime`, file: `components/${file}` }
}

/**
 * Gets what a 1.x import specifier resolves to.
 *
 * It answers `vuex`, a 1.x package name, a deep path to a 1.x component, and the router package's component index,
 * `druxt-router/dist/components`, which no other 1.x package had.
 *
 * @param specifier - The import specifier.
 * @returns A path below compat's `runtime/aliases/`, or `components/` and the name of a component, or undefined when compat does not answer the specifier.
 */
export const legacyAlias = (specifier: string): string | undefined => {
  if (specifier === 'vuex') return 'vuex'
  if ((LEGACY_PACKAGES as readonly string[]).includes(specifier)) return specifier
  if (/^druxt-router\/(?:dist\/)?components$/.test(specifier)) return 'druxt-router-components'
  const deep = specifier.match(/^(druxt(?:-[a-z]+)?)\/(?:dist\/)?components\/(?:blocks\/)?([A-Za-z]+)\.vue$/)
  if (deep && (LEGACY_PACKAGES as readonly string[]).includes(deep[1]!) && (LEGACY_COMPONENTS as readonly string[]).includes(deep[2]!)) return `components/${deep[2]}`
  return undefined
}

/**
 * Tells whether a specifier is a 1.x import that compat does not answer.
 *
 * It is a path below a 1.x package that has no alias, such as a plugin or a server middleware path.
 *
 * @param specifier - The import specifier.
 */
export const isLegacyUnanswered = (specifier: string): boolean =>
  !legacyAlias(specifier) && (LEGACY_PACKAGES as readonly string[]).some((name) => specifier === name || specifier.startsWith(`${name}/`))
