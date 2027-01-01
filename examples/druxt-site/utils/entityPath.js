// The path Drupal serves an entity at when it has no alias, by entity type.
const internalPaths = {
  node: ({ drupal_internal__nid: id }) => id && `/node/${id}`,
  taxonomy_term: ({ drupal_internal__tid: id }) => id && `/taxonomy/term/${id}`,
}

/**
 * The path to link an entity at. It is the entity's alias, or Drupal's own path for an entity without one. Either
 * goes under the URL prefix of the entity's language, which needn't be the langcode, so it comes from
 * `$druxt.urlPrefix()`.
 *
 * The entity needs its `path` field, and its `drupal_internal__nid` or `drupal_internal__tid` for the fallback, so a
 * component that limits its query's fields asks for them.
 *
 * @param {object} $druxt - The Druxt plugin, `this.$druxt` in a component.
 * @param {object} entity - The JSON:API resource.
 *
 * @returns {string|undefined} The path, or nothing when the entity can't be linked to.
 */
export const entityPath = ($druxt, entity) => {
  const attributes = (entity || {}).attributes || {}
  if (!attributes.path) return undefined

  const { alias, langcode } = attributes.path
  const entityType = ((entity || {}).type || '').split('--')[0]
  const path =
    alias || (internalPaths[entityType] || (() => undefined))(attributes)
  if (!path) return undefined

  const prefix = $druxt.urlPrefix(langcode)
  return prefix ? `/${prefix}${path}` : path
}
