/**
 * Tells whether the settings turn schema refresh off.
 *
 * Refresh is on while the setting is unset. A value that is set and not truthy turns it off, as 1.x read the option:
 * `NUXT_PUBLIC_DRUXT_SCHEMA_REFRESH=0` gives the number 0, and Drupal's settings can publish 0 too.
 *
 * @param refresh - The `schema.refresh` setting.
 * @returns Whether refresh is off.
 */
export const refreshOff = (refresh: unknown): boolean => refresh !== undefined && refresh !== null && !refresh
