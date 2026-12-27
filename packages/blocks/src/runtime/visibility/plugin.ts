/** A block plugin's name, split into the plugin and its derivative. */
export interface DruxtBlockPluginParts {
  /** The plugin, such as `system_menu_block`. */
  plugin: string
  /** The derivative, such as the menu `main`. It is not set for a plugin without one. */
  pluginId?: string
}

/**
 * Splits a block plugin's name at its first colon, into the plugin and its derivative.
 *
 * 1.x named a block's wrapper candidates from these two parts.
 *
 * @param plugin - The placement's plugin, such as `system_menu_block:main` or `block_content:<uuid>`.
 * @returns The plugin, and the derivative when the name has one.
 *
 * @example @lang js
 * pluginParts('system_menu_block:main') // { plugin: 'system_menu_block', pluginId: 'main' }
 * pluginParts('system_branding_block') // { plugin: 'system_branding_block' }
 */
export const pluginParts = (plugin: string): DruxtBlockPluginParts => {
  const at = plugin.indexOf(':')
  return at < 0 ? { plugin } : { plugin: plugin.slice(0, at), pluginId: plugin.slice(at + 1) }
}

/**
 * The core plugins whose output is Drupal's own, such as the status messages or the admin tabs.
 *
 * Their blocks render nothing.
 */
export const DRUXT_SILENT_BLOCK_PLUGINS: readonly string[] = ['help_block', 'local_tasks_block', 'local_actions_block', 'system_messages_block']

/** The block content entity a `block_content` placement shows, from its content dependency. */
export interface DruxtBlockContentTarget {
  /** The JSON:API resource type, such as `block_content--basic`. */
  type: string
  /** The block content entity's uuid. */
  uuid: string
}

/**
 * Gets the block content entity a placement shows.
 *
 * It is read from the placement's first content dependency, which has the form `block_content:<bundle>:<uuid>`. No
 * request is made.
 *
 * @param dependencies - The placement's dependencies.
 * @returns The entity's type and uuid. Undefined for a placement without that dependency, which renders nothing.
 *
 * @example @lang js
 * blockContentTarget({ content: ['block_content:banner_block:9aadf4a1-ded6-4017-a10d-a5e043396edf'] })
 * // { type: 'block_content--banner_block', uuid: '9aadf4a1-ded6-4017-a10d-a5e043396edf' }
 */
export const blockContentTarget = (dependencies: Record<string, unknown> | undefined): DruxtBlockContentTarget | undefined => {
  const content = (dependencies?.content as unknown[] | undefined)?.[0]
  if (typeof content !== 'string') return undefined
  const [entityType, bundle, uuid] = content.split(':')
  return entityType === 'block_content' && bundle && uuid ? { type: `block_content--${bundle}`, uuid } : undefined
}

/** A bundled wrapper that renders another module's component, and the package that provides the component. */
export interface DruxtBlockHandoff {
  /** The bundled wrapper, such as `DruxtBlockSystemMenuBlock`. */
  wrapper: string
  /** The component it renders, by name, such as `DruxtMenu`. */
  component: string
  /** The package that registers the component. */
  module: string
}

/** The bundled wrappers that hand off to another module, by plugin. */
export const DRUXT_BLOCK_HANDOFFS: Readonly<Record<string, DruxtBlockHandoff>> = {
  block_content: { wrapper: 'DruxtBlockBlockContent', component: 'DruxtEntity', module: '@druxt/entity' },
  system_menu_block: { wrapper: 'DruxtBlockSystemMenuBlock', component: 'DruxtMenu', module: '@druxt/menu' },
  system_breadcrumb_block: { wrapper: 'DruxtBlockSystemBreadcrumbBlock', component: 'DruxtBreadcrumb', module: '@druxt/breadcrumb' },
  views_block: { wrapper: 'DruxtBlockViewsBlock', component: 'DruxtView', module: '@druxt/views' },
}
