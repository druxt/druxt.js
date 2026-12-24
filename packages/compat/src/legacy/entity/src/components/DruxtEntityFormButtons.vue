<script>
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'

/**
 * Used by the DruxtEntityForm component to render Druxt Wrapper themeable
 * buttons.
 */
export default {
  name: 'DruxtEntityFormButtons',

  extends: DruxtModule,

  props: {
    /**
     * Drupal Field schema information.
     *
     * @type {object}
     */
    schema: {
      type: Object,
      required: true,
    },
  },

  methods: {
    /**
     * Get scoped slots for Entity form buttons.
     *
     * @return {object} Scoped slots for the `submit` and `reset` buttons, and a default slot rendering both.
     */
    getScopedSlots() {
      const buttons = ['submit', 'reset']

      const scopedSlots = Object.fromEntries(
        buttons.map((button) => [
          button,
          (attrs) =>
            this.$createElement(
              'button',
              {
                attrs,
                domProps: {
                  id: button,
                },
                on: {
                  click: (e) => {
                    e.preventDefault()
                    if (button === 'submit') {
                      /**
                       * Emitted when the Submit button is pressed, with the
                       * buttons' own `value`. DruxtEntityForm binds none, so
                       * there it is `null`.
                       */
                      this.$emit('submit', this.model)
                    } else {
                      /**
                       * Emitted when the Reset button is pressed, with the
                       * buttons' own `value`. DruxtEntityForm binds none, so
                       * there it is `null`.
                       */
                      this.$emit('reset', this.model)
                    }
                  },
                },
              },
              [button.charAt(0).toUpperCase() + button.slice(1)],
            ),
        ]),
      )

      // Build default slot.
      scopedSlots.default = (attrs) =>
        Object.keys(scopedSlots)
          .filter((key) => !['default', '_normalized'].includes(key))
          .map((key) => scopedSlots[key](attrs))

      return scopedSlots
    },
  },

  druxt: {
    /**
     * Provides the available component naming options for the Druxt Wrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} context.schema - The DruxtSchema object.
     * @returns {Array} The component naming options.
     */
    componentOptions: ({ schema }) => {
      let options = []
      // Ensure that the schema config data is present.
      if (schema.config) {
        options = [
          [
            schema.config.entityType,
            schema.config.bundle,
            schema.config.mode,
            schema.config.schemaType,
          ],
          [schema.resourceType, schema.config.mode, schema.config.schemaType],
          [
            schema.config.entityType,
            schema.config.bundle,
            schema.config.schemaType,
          ],
          [schema.resourceType, schema.config.schemaType],
        ]
      }
      options.push(['default'])
      return options
    },
  },
}
</script>
