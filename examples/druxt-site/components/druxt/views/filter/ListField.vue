<template>
  <label class="views-filter">
    <span v-text="filter.expose.label" />
    <select
      :value="model || ''"
      :data-filter="filter.expose.identifier"
      @change="model = $event.target.value || undefined"
    >
      <option value="">- Any -</option>
      <option
        v-for="[key, label] of options"
        :key="key"
        :value="key"
        v-text="label"
      />
    </select>
  </label>
</template>

<script>
import { DruxtViewsFilterMixin } from 'druxt-views'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'

// "- Any -" is no value. A filter the view clears comes back as `null`, and a URL can hold an empty one, such as
// `?filter[difficulty]=`. Passed up as they are, either asks Drupal for an empty difficulty.
const any = (value) => (value === null || value === '' ? undefined : value)

// An exposed filter on a list field, such as the recipes view's Difficulty. DruxtViewsFilter picks this component for
// the filter plugin `list_field`, and the mixin gives it the filter and a `model` that DruxtView reads on change. The
// view then asks Drupal for the filtered results and writes the filter to the URL.
//
// "- Any -" sets the model to nothing, not to an empty string. Drupal takes an empty value as a value to match, and no
// recipe has an empty difficulty.
export default {
  name: 'DruxtViewsFilterListField',

  mixins: [DruxtViewsFilterMixin],

  data: () => ({ allowed: {} }),

  // The values a list field allows are in its field storage, in the page's language.
  async fetch() {
    const type = 'field_storage_config--field_storage_config'
    const [entityType] = this.filter.table.split('__')
    const field = this.filter.field.replace(/_value$/, '')
    const query = new DrupalJsonApiParams()
      .addFilter('drupal_internal__id', `${entityType}.${field}`)
      .addFields(type, ['settings'])
    const { data } = await this.$store.dispatch('druxt/getCollection', {
      type,
      query,
      prefix: this.langcode,
    })
    this.allowed =
      ((((data || [])[0] || {}).attributes || {}).settings || {})
        .allowed_values || {}
  },

  computed: {
    options: ({ allowed }) => Object.entries(allowed),
  },

  // A link to another filter keeps this component and changes only its value, so the select follows it. The mixin
  // passes the change back up, and DruxtView ignores a filter it already holds.
  watch: {
    value(to) {
      if (any(to) !== this.model) this.model = any(to)
    },
  },

  // A page opened with an empty filter in its URL starts on "- Any -", and the mixin passes that up.
  created() {
    this.model = any(this.model)
  },
}
</script>

<style scoped>
.views-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}
</style>
