/**
 * Builds the error of a build that got no entity display from Drupal.
 *
 * Drupal says nothing of what it withheld unless `jsonapi.debug` is on, so an empty list has more than one cause, and
 * access is the likely one on a site that has content types. A `druxt.schema.filter` that matches no display empties
 * the build too. The message names each.
 *
 * @param hint - What the build's credentials suggest, from `buildCredentialsHint()`. Empty when they suggest nothing.
 * @returns The message.
 */
export const noSchemasMessage = (hint = ''): string => [
  'No Druxt schema files generated.',
  'The build found no enabled entity display to generate a schema from.',
  'The site may have no content types yet, the `druxt.schema.filter` option may leave every display out, or Drupal may be withholding its displays from the build.',
  'Grant the build\'s role the "access druxt resources" permission, and check the resources listed at /admin/config/services/druxt.',
  'To see what Drupal withheld, set `jsonapi.debug: true` under `parameters` in the services file of a development site, then rebuild its cache.',
  hint,
].filter(Boolean).join(' ')
