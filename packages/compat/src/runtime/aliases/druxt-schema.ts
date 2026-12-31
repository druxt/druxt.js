/**
 * The exports of 1.x's `druxt-schema` package, as 2.x provides them.
 *
 * `DruxtSchema` is the class that generates schemas, as it was in 1.x. `DruxtSchemaStore` is the Pinia store
 * definition, `useDruxtSchemaStore`.
 */
export { DruxtSchema } from '@druxt/schema/generator'
export { useDruxtSchemaStore as DruxtSchemaStore } from '@druxt/schema/runtime'
export { DruxtSchemaMixin } from '../mixins/schema'
