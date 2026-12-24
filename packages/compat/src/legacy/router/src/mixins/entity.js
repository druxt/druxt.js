import { mapActions, mapState } from 'vuex'

/**
 * The DruxtRouterEntityMixin Vue.js mixin provides easy integration with the
 * DruxtJS Router Vuex store, including on-demand loading of JSON:API resources.
 *
 * **Warning:** This mixin relies on the deprecated `druxtRouter/getEntity` Vuex
 * store action, which is removed in druxt-router 2.0.0. Use the DruxtEntity
 * component instead.
 *
 * @see {@link https://druxtjs.org/modules/entity|DruxtEntity}
 *
 * @mixin
 *
 * @example @lang vue
 * <template>
 *   <div v-if="!$fetchState.pending">
 *     {{ entity }}
 *   </div>
 * </template>
 *
 * <script>
 * import { DruxtRouterEntityMixin } from 'druxt-router'
 *
 * export default {
 *   mixins: [DruxtRouterEntityMixin]
 * }
 * </script>
 */
const DruxtRouterEntityMixin = {
  /**
   * Vue.js Properties.
   */
  props: {
    /**
     * The Drupal display mode.
     *
     * @type {string}
     * @default default
     */
    mode: {
      type: String,
      default: 'default',
    },

    /**
     * The JSON:API resource type.
     *
     * @type {string}
     */
    type: {
      type: String,
      required: true,
    },

    /**
     * The Drupal entity UUID.
     *
     * @type {string}
     */
    uuid: {
      type: String,
      required: true,
    },
  },

  /**
   * Loads the JSON:API resource via the Vuex store.
   */
  async fetch() {
    // Use resource from Vuex store if available.
    if (typeof this.entities[this.uuid] !== 'undefined') {
      this.entity = this.entities[this.uuid]
      return
    }

    // Otherwise invoke getResource() to retrieve it from Drupal.
    if (!this.entity && this.uuid && this.type) {
      const resource = await this.getResource({
        id: this.uuid,
        type: this.type,
      })
      this.entity = resource.data
      this.loading = false
    }
  },

  /**
   * Vue.js Data object.
   *
   * Used for on-demand JSON:API resource loading.
   *
   * @property {object} entity - The Drupal entity JSON:API resource.
   * @property {boolean} loading - The loading state.
   */
  data: () => ({
    entity: false,
    loading: true,
  }),

  /**
   * Vue.js Computed properties.
   *
   * - Maps Vuex `entities` state to `this->entities`.
   *
   * @property {object} entities - The mapped Druxt Router Vuex `entities` state.
   * @see {@link https://druxtjs.org/api/packages/druxt/stores/druxt|DruxtStore}
   */
  computed: {
    ...mapState({
      entities: (state) => state.druxt.resources,
    }),
  },

  /**
   * Vue.js Methods.
   *
   * - Maps Vuex `druxtRouter/getEntity` action to `this->getEntity()`.
   * - Maps Vuex `druxt/getResource` action to `this->getResource()`.
   *
   * @see {@link ../stores/router|DruxtRouterStore}
   * @see {@link https://druxtjs.org/api/packages/druxt/stores/druxt|DruxtStore}
   */
  methods: {
    ...mapActions({
      getEntity: 'druxtRouter/getEntity',
      getResource: 'druxt/getResource',
    }),
  },
}

export { DruxtRouterEntityMixin }
