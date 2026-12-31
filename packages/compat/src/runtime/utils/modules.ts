/**
 * The core module components.
 *
 * Their 1.x `value` and `input` are `modelValue` and `update:modelValue` on 2.x, so a 1.x use of them is rewritten.
 * A site's own module on compat's `DruxtModule` takes both, so it needs no rewrite.
 */
export const DRUXT_MODULE_TAGS = ['Druxt', 'DruxtEntity', 'DruxtEntityForm', 'DruxtField', 'DruxtRouter', 'DruxtRouterEntity', 'DruxtView', 'DruxtMenu', 'DruxtBreadcrumb', 'DruxtBlock', 'DruxtBlockRegion', 'DruxtSite'] as const

/** A PascalCase name in kebab-case: `DruxtEntity` is `druxt-entity`. */
const kebab = (name: string): string => name.replace(/[A-Z]/g, (letter, index) => `${index ? '-' : ''}${letter.toLowerCase()}`)

const tags = new Set<string>(DRUXT_MODULE_TAGS.flatMap((name) => [name, kebab(name)]))

/**
 * Tells whether a tag names a core module, by its PascalCase or its kebab-case name.
 *
 * @param tag - The tag.
 */
export const isDruxtModuleTag = (tag: string): boolean => tags.has(tag)
