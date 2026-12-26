// The runtime exports. They are kept apart from the Nuxt module, so the browser bundle never imports @nuxt/kit.

// Types: the settings, the entity model and its fields.
export type * from './types'

// The props a wrapper declares.
export { druxtEntityFormButtonsProps, druxtEntityProps, druxtFieldProps } from './props'

// The composables a wrapper reads its entity or field through.
export { useDruxtEntity, useDruxtField } from './composables'
export type { DruxtEntityWrapperProps, DruxtFieldWrapperProps, UseDruxtEntity, UseDruxtField } from './composables'

// The module contract DruxtEntity and DruxtEntityForm share.
export { DRUXT_FIELD_ENTITY, entityContract, failureText } from './contract'
export type { DruxtEntityContract, DruxtEntityContractProps, DruxtEntityDisplayHeld, DruxtEntityHeld, DruxtEntitySchemaNotice, EntityContractOptions } from './contract'

// The form's context: its save, reset and state.
export { DRUXT_ENTITY_FORM, useDruxtEntityForm } from './form'
export type { DruxtEntityFormContext, DruxtEntityFormStatus } from './form'

// The JSON:API query, and the fields built from a schema.
export { getQuery, isEmpty } from './query'
export { buildFields, matchesField } from './fields'
export type { BuildFieldsContext } from './fields'

// A field's kind, items, label and classes.
export { classesFor, DRUXT_BASE_FIELD_LABELS, DRUXT_ENTITY_BASE_FIELD_LABELS, isMultiple, itemsFor, kindOf, labelFor, labelKeyFor } from './field'
export type { DruxtFieldKind, DruxtFieldLabel } from './field'

// Formatter settings, and a formatter given in place of the display's.
export { applyDisplay, resolveFormatterSettings } from './formatters'
export type { DruxtFieldDisplay } from './formatters'

// Date output: PHP patterns, named formats and time ago.
export { formatNamedDate, formatPhpDate, timeAgo } from './date-output'
export type { DateLocale, NamedDateOptions } from './date-output'

// Where a link field's item points, as the default output links it.
export { linkTarget } from './link'
export type { DruxtLinkTarget } from './link'

// The default renderers for a field's items, widgets and choices.
export { renderChoices, renderItem, renderListItem, renderWidget, widgetKindOf } from './render'
export type { DruxtChoice, DruxtFieldRelationshipItem, RenderChoicesOptions, RenderItemOptions, RenderWidgetOptions } from './render'

// The formatter and widget plugins Druxt covers.
export { DRUXT_FORMATTERS, DRUXT_WIDGETS } from './field-plugins'
export type { DruxtPluginCoverage, DruxtWidgetKind } from './field-plugins'
