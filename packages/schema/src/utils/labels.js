/**
 * A schema with a language's labels and descriptions for its fields.
 *
 * @param {object} schema - The schema, as built in the default language. It is not changed.
 * @param {object} labels - Each translated field's `label` and `description`, by field ID.
 *
 * @returns {object} The schema with those fields' labels and descriptions.
 */
export const withLabels = (schema, labels) => ({
  ...schema,
  fields: (schema.fields || []).map((field) =>
    labels[field.id]
      ? {
          ...field,
          description: labels[field.id].description,
          label: { ...field.label, text: labels[field.id].label },
        }
      : field,
  ),
})
