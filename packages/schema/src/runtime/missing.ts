/**
 * Marks a display that Drupal does not have.
 *
 * The built chunk for it is then out of date too, and nothing is held for it.
 *
 * It is registered with `Symbol.for`, so two copies of the package in one app agree on it.
 */
export const MISSING: unique symbol = Symbol.for('druxt.schema.missing')
