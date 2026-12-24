<script>
import merge from 'deepmerge'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import DruxtDebug from 'druxt/dist/components/DruxtDebug.vue'
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'
import Vue from 'vue'
import { mapActions } from 'vuex'

/**
 * Returns entity data as JSON, without its included resources.
 *
 * The component stores this JSON as the pristine copy, which is the entity as
 * last taken from the store, a fetch or a save. The model has unsaved edits
 * when it differs from that copy.
 *
 * @param {object} data - The JSON:API resource data.
 * @return {string} The JSON.
 */
const pristineOf = (data) => {
  const rest = { ...(data || {}) }
  delete rest.included
  return JSON.stringify(rest)
}

/**
 * Checks that a stored copy of an entity has every field the model has.
 * After a flush, a collection can store a copy with fewer fields before the
 * entity's own fetch answers.
 *
 * @param {object} stored - The stored JSON:API resource data.
 * @param {object} model - The model object.
 * @return {boolean} True when the stored copy has the model's fields.
 */
const hasFieldsOf = (stored, model) =>
  ['attributes', 'relationships'].every((key) =>
    Object.keys((model || {})[key] || {}).every(
      (field) => field in ((stored || {})[key] || {}),
    ),
  )

/**
 * Returns, as JSON, the resources that the relationships of entity data link
 * to. Included resources belong to those links, so two copies of an entity
 * can share them only when this JSON matches.
 *
 * @param {object} data - The JSON:API resource data.
 * @return {string} The JSON.
 */
const linkageOf = (data) => {
  const relationships = (data || {}).relationships || {}
  return JSON.stringify(
    Object.keys(relationships)
      .sort()
      .map((key) => [
        key,
        []
          .concat((relationships[key] || {}).data || [])
          .map((o) => [o.type, o.id]),
      ]),
  )
}

/**
 * The DruxtEntity component renders a Drupal Content Entity by JSON:API
 * resource type, UUID, view mode and schema type.
 *
 * Fields are rendered as DruxtField components, based on the Drupal display
 * mode configuration.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example @lang vue
 * <DruxtEntity
 *   type="node--article"
 *   :uuid="uuid"
 *   mode="teaser"
 * />
 *
 * @example <caption>DruxtEntity with v-model</caption> @lang vue
 * <template>
 *   <DruxtEntity v-model="model" type="node--article" :uuid="uuid" />
 * </template>
 *
 * <script>
 * export default {
 *   data: () => ({ model: undefined }),
 * }
 *
 * @example <caption>DruxtEntity Wrapper component boilerplate</caption> @lang vue
 * <template>
 *   <DruxtDebug :json="entity" />
 * </template>
 *
 * <script>
 * import { DruxtEntityMixin } from 'druxt-entity'
 * export default {
 *   mixins: [DruxtEntityMixin]
 * }
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @example <caption>DruxtEntity default slot (template injection)</caption> @lang vue
 * <DruxtEntity type="" uuid="">
 *   <template #default="{ entity }">
 *     <!-- Do whatever you want here -->
 *     <DruxtDebug :json="entity" />
 *   </template>
 * </DruxtEntity>
 */
export default {
  name: 'DruxtEntity',

  components: { DruxtDebug },

  extends: DruxtModule,

  /** */
  props: {
    /**
     * Drupal display mode.
     *
     * @type {string}
     * @default default
     */
    mode: {
      type: String,
      default: 'default',
    },

    /**
     * Module settings object.
     *
     * @type {ModuleSettings}
     * @default {}
     */
    settings: {
      type: Object,
      default: () => ({}),
    },

    /**
     * Drupal display schema type, 'view' or 'form'.
     *
     * @type {('view'|'form')}
     */
    schemaType: {
      type: String,
      default: undefined,
    },

    /**
     * JSON:API resource type.
     *
     * @type {string}
     */
    type: {
      type: String,
      required: true,
    },

    /**
     * Entity UUID.
     *
     * @type {(boolean|string)}
     * @default false
     */
    uuid: {
      type: [Boolean, String],
      default: false,
    },
  },

  /**
   * Provides the reactive entity model and display schema state.
   *
   * @param {object} vm - The component ViewModel.
   * @param {string} vm.type - The JSON:API resource type.
   * @param {object} vm.value - The Vue.js v-model value. If set, it provides the entity data directly and the JSON:API fetch is skipped.
   * @property {object} model - The model object.
   * @property {object} schema - The DruxtSchema object.
   * @property {string} schemaError - Why the schema couldn't be loaded, when the display exists but loading it failed.
   */
  data: ({ type, value }) => ({
    model: {
      attributes: {},
      relationships: {},
      included: undefined,
      type,
      ...value,
    },
    schema: null,
    schemaError: undefined,
  }),

  fetchKey(getCounter) {
    const parts = [
      'DruxtEntity',
      this.type,
      this.uuid,
      this.mode,
      this.schemaType,
    ].filter((o) => o)
    return [...parts, getCounter(parts.join(':'))].join(':')
  },

  /** */
  computed: {
    /**
     * Whether the model holds edits that aren't saved.
     *
     * The model is compared with the pristine copy, which is the entity as last
     * taken from the store, a fetch or a save. Setting the model to a value
     * equal to that copy isn't an edit. A component whose parent passes `value`
     * holds its parent's data and is never dirty.
     *
     * @return {boolean} `true` when the model differs from the pristine copy.
     */
    dirty() {
      return this.hasEdits()
    },

    /**
     * The Entity object.
     *
     * @param {object} vm - The component ViewModel.
     * @param {object} vm.model - The model object.
     * @param {object} vm.storedEntity - The entity's resource in the store.
     * @param {object} vm.value - The Vue.js v-model value.
     * @return {object} A copy of the stored entity, with the model's included resource data. A copy of the model when the parent passes `value`. Also a copy of the model when nothing is stored or the stored entity lacks fields the model has.
     */
    entity: ({ model, storedEntity, value }) => {
      if (
        (value !== undefined && value !== null) ||
        !storedEntity ||
        !hasFieldsOf(storedEntity, model)
      )
        return { ...model }
      const entity = JSON.parse(JSON.stringify(storedEntity))
      if ((model || {}).included !== undefined) entity.included = model.included
      return entity
    },

    /**
     * Entity fields based on Display mode.
     *
     * @param {object} vm - The component ViewModel.
     * @param {object[]} vm.errors - Form submission response errors, if any.
     * @param {Function} vm.isEmpty - Checks if an Entity field is empty.
     * @param {string} vm.lang - The current language code.
     * @param {object} vm.model - The model object.
     * @param {object} vm.schema - The DruxtSchema object.
     * @param {('view'|'form')} vm.schemaType - Drupal display schema type, 'view' or 'form'.
     * @return {object} Field objects keyed by field ID, each containing the field's schema, value, errors and relationship status.
     */
    fields: ({ errors, isEmpty, lang, model, schema, schemaType }) => {
      if (!schema) return false

      const fields = {}
      for (const field of schema.fields || []) {
        const relationship =
          !!((field.settings || {}).storage || {}).target_type ||
          !!(model.relationships || {})[field.id]
        const value = relationship
          ? ((model || {}).relationships || {})[field.id]
          : ((model || {}).attributes || {})[field.id]

        // Filter out empty fields if not using the Form schema type.
        // @todo - Make this configurable?
        if (schemaType !== 'form' && isEmpty(value)) continue

        fields[field.id] = {
          id: field.id,
          // @todo - Remove deprecated 'data'.
          data: value,
          errors: (errors || []).filter((o) =>
            ((o.source || {}).pointer || '').startsWith(
              `/data/attributes/${field.id}`,
            ),
          ),
          langcode: lang,
          relationship,
          schema: {
            config: schema.config,
            ...field,
          },
          value,
        }
      }

      return fields
    },

    /**
     * The entity's resource data in the store, under the entity's language.
     *
     * @param {object} vm - The component ViewModel.
     * @param {object} vm.$store - The Vuex store.
     * @param {string} vm.lang - The current language code.
     * @param {object} vm.model - The model object.
     * @param {string} vm.type - The JSON:API resource type.
     * @param {(boolean|string)} vm.uuid - The entity UUID.
     * @return {object} The stored JSON:API resource data, or `undefined`.
     * @private
     */
    storedEntity: ({ $store, lang, model, type, uuid }) => {
      const id = uuid || (model || {}).id
      if (!id) return undefined
      return (
        (((($store.state.druxt || {}).resources || {})[type] || {})[id] || {})[
          lang
        ] || {}
      ).data
    },
  },

  watch: {
    mode() {
      this.$fetch()
    },

    settings() {
      this.$fetch()
    },

    schemaType() {
      this.$fetch()
    },

    type() {
      this.$fetch()
    },

    uuid() {
      // Put-away edits belong to one entity, so another entity starts with
      // none in any language. Drop them here and not in the fetch: the store
      // can hand over the next entity before the fetch runs.
      this._druxtDrafts = {}
      // Nuxt 2's $fetch() hands back a running fetch, which is for the
      // previous uuid and drops its answer. Wait for it to end, so the fetch
      // started here is for this uuid.
      this.fetchAgain()
    },
  },

  created() {
    // These are set here and not in `data`, which Nuxt sends in the page
    // payload.
    // The pristine copy as JSON.
    this._druxtPristine = undefined
    // A reactive count of the changes to the pristine copy. `dirty` reads it,
    // so Vue works `dirty` out again when the copy changes.
    this._druxtPristineVersion = Vue.observable({ value: 0 })
    // The language of the pristine copy.
    this._druxtPristineLang = undefined
    // The language of the model. After a language change, this is the
    // previous language until the next one loads.
    this._druxtModelLang = undefined
    // Whether a pristine copy has been taken yet. The default language has
    // no code, and an unset language can't answer that.
    this._druxtLoaded = false
    // The unsaved edits put away for each other language.
    this._druxtDrafts = {}
    // Whether the fetch has asked once more after a flush.
    this._druxtFetchedAgain = false
    // Whether Drupal refused the entity.
    this._druxtRefused = false
    // Set while a form's save runs, to the entity ID and language of the
    // save and the JSON of the model it sent.
    this._druxtSaving = undefined

    // The watchers run in the browser only. They leave the model alone while
    // the parent passes `value`, and follow the store once the parent stops.
    if (this.$isServer) return

    // Follow the entity's resource in the store.
    this.$watch('storedEntity', (to, from) => {
      if (to === from) return
      // After a language switch, the lang watcher fetches the new translation.
      // Leave the model to that fetch.
      if (this._druxtLoaded && this._druxtPristineLang !== this.lang) return
      // A flush removed the stored entity. Keep showing the model and fetch
      // again.
      if (!to) {
        if (from) this.fetchAgain()
        return
      }
      if (this.value !== undefined && this.value !== null) return
      // A copy with fewer fields than the model isn't the whole entity. The
      // fetch that follows a flush brings the rest.
      if (!hasFieldsOf(to, this.model)) return
      // The store makes a new object for each write, even one that changes
      // nothing, such as this entity's own fetch. Skip a write that matches
      // the pristine copy.
      if (pristineOf(to) === this._druxtPristine) return
      // Unsaved edits win over the store. An edit made while a save runs
      // counts too, even one that puts back the value from before the save.
      if (this.hasEdits() || this.editedSinceSent()) return
      this.setModelFromStore({ ...to, included: (this.model || {}).included })
    })

    // An entity Drupal refused has nothing in the store to follow. When the
    // whole store is cleared, as it is after a sign-in, ask Drupal again.
    this.$watch(
      () => (this.$store.state.druxt || {}).resources,
      (to, from) => {
        if (to !== from && this._druxtRefused && !this.storedEntity)
          this.fetchAgain()
      },
    )
  },

  beforeMount() {
    // A server-rendered entity doesn't fetch on the client, so take the model
    // it was hydrated with as the pristine copy. This can't happen in
    // `created`: Nuxt restores that model in a created hook that runs after
    // this component's own.
    if (this.$isServer || (this.value !== undefined && this.value !== null))
      return
    if (typeof this._druxtPristine !== 'string' && (this.model || {}).id) {
      this.setPristine(this.model)
    }
  },

  mounted() {
    // If static, re-fetch data allowing for cache-bypass.
    // @TODO - Don't re-fetch in serverless configuration.
    if (this.$store.app.context.isStatic) {
      this.$fetch()
    }
  },

  methods: {
    /**
     * Whether the model was edited after a form's running save sent it. The
     * save must be for this entity, in the language the model is in. Such an
     * edit is unsaved even when it matches the pristine copy, which is still
     * the one from before the save.
     *
     * @return {boolean} `true` when the model was edited since the save started.
     * @private
     */
    editedSinceSent() {
      const saving = this._druxtSaving
      if (!saving || saving.id !== (this.model || {}).id) return false
      // A language change ends this check. The model that was sent is put
      // away then, and the next language's model takes its place.
      if (
        saving.lang !== this._druxtModelLang ||
        saving.lang !== this._druxtPristineLang
      )
        return false
      return pristineOf(this.model) !== saving.sent
    },

    /**
     * Fetches again, once any running fetch settles. A flush calls for this
     * even while a fetch runs, because that fetch may have read the store
     * before the flush emptied it.
     *
     * @return {Promise} The fetch.
     * @private
     */
    async fetchAgain() {
      // Without Nuxt's `$fetch` there is no way to fetch again.
      if (typeof this.$fetch !== 'function') return
      if (this._fetchPromise) await this._fetchPromise
      return this.$fetch()
    },

    /**
     * Builds the query for the JSON:API request.
     *
     * @param {ModuleSettings} settings - The merged module and component settings object.
     *
     * @return {boolean|object} The DrupalJsonApiParams query object.
     */
    getQuery(settings) {
      const query = new DrupalJsonApiParams()

      // Add includes.
      if (settings.query.include && Array.isArray(settings.query.include)) {
        query.addInclude(settings.query.include)
      }

      let rootFields = []
      if (settings.query.fields && Array.isArray(settings.query.fields)) {
        // If the first item is a string, this is a root level filter array.
        if (
          settings.query.fields.length === 0 ||
          typeof settings.query.fields[0] === 'string' ||
          typeof settings.query.fields[0] === 'undefined'
        ) {
          rootFields = settings.query.fields
          // Otherwise this is an array structure field map.
        } else if (Array.isArray(settings.query.fields[0])) {
          rootFields =
            settings.query.fields.find(
              (a) =>
                a.length === 0 ||
                typeof [...a].pop() === 'string' ||
                typeof [...a].pop() === 'undefined',
            ) || []

          // Apply included field mapping.
          const fieldMaps = settings.query.fields.filter(
            (a) =>
              a.length == 2 && typeof a[0] === 'string' && Array.isArray(a[1]),
          )
          for (const fieldMap of fieldMaps) {
            query.addFields(fieldMap[0], fieldMap[1])
          }
        }
      }

      // If Schema mode, generate list including schema fields and explicitly
      // defined fields.
      if (settings.query.schema) {
        rootFields = [
          ...((this.schema || {}).fields || []).map((o) => o.id),
          ...rootFields,
        ]
      }

      // Apply root fields filter.
      if (rootFields.length) {
        query.addFields(this.type, rootFields)
      }

      return query
    },

    /**
     * Whether entity data has every attribute and relationship the model has.
     *
     * @param {object} data - The JSON:API resource data.
     * @return {boolean} `false` for a copy with fewer fields than the model.
     * @private
     */
    hasModelFields(data) {
      return hasFieldsOf(data, this.model)
    },

    /**
     * Whether the model differs from the pristine copy, worked out on each
     * call. `dirty` is the cached form of this check.
     *
     * @return {boolean} `true` when the model holds unsaved edits.
     * @private
     */
    hasEdits() {
      // Read the count before any early return, so `dirty` is worked out again
      // when the pristine copy changes and not only when the model does.
      const version = (this._druxtPristineVersion || {}).value
      if (
        (this.value !== undefined && this.value !== null) ||
        typeof this._druxtPristine !== 'string'
      )
        return false
      return (
        version !== undefined && pristineOf(this.model) !== this._druxtPristine
      )
    },

    /**
     * Checks if an Entity field is empty.
     *
     * @param {*} value - Field value.
     * @return {boolean} `true` if the field value is empty.
     */
    isEmpty(value) {
      if (typeof value === 'undefined') return true

      if (!value) return true

      if (Array.isArray(value.data) && !value.data.length) return true

      if (typeof value.data !== 'undefined' && !value.data) return true

      return false
    },

    /**
     * Returns entity data as JSON, without its included resources, in the form
     * the pristine copy is kept in.
     *
     * @param {object} data - The JSON:API resource data.
     * @return {string} The JSON.
     * @private
     */
    pristineOf(data) {
      return pristineOf(data)
    },

    /**
     * Sets the model to a copy of stored entity data, and makes that data the
     * pristine copy.
     *
     * @param {object} data - The JSON:API resource data, with any included resource data.
     * @private
     */
    setModelFromStore(data) {
      this.setPristine(data)
      this.model = JSON.parse(JSON.stringify(data || {}))
    },

    /**
     * Takes entity data as the pristine copy, which is the copy the model is
     * compared with to find unsaved edits. Its JSON is kept on the instance,
     * outside `data`, so it stays out of the page payload.
     *
     * @param {object} data - The JSON:API resource data.
     * @param {string} [lang] - The language the data is in, when it isn't the component's.
     * @private
     */
    setPristine(data, lang = this.lang) {
      this._druxtPristine = pristineOf(data)
      this._druxtPristineVersion.value += 1
      this._druxtPristineLang = lang
      // The model is in this language too. A language change alone doesn't
      // update this: the model stays in the previous language until the next
      // one loads.
      this._druxtModelLang = lang
      this._druxtLoaded = true
    },

    /**
     * Puts away the previous language's unsaved edits and brings back the
     * current language's. With edits to bring back, the model changes to the
     * current language at once. Without any, the model stays in the previous
     * language, edits included, until the current one loads. Does nothing
     * unless the language has changed since the pristine copy was taken.
     *
     * @private
     */
    switchLanguage() {
      const from = this._druxtPristineLang
      // The default language has no code, so an empty `from` can't mean
      // "nothing loaded yet". `_druxtLoaded` says that.
      if (
        !this._druxtLoaded ||
        from === this.lang ||
        (this.model || {}).id !== this.uuid
      )
        return

      const drafts = this._druxtDrafts || (this._druxtDrafts = {})
      // Put away a copy of the model, so an edit made while the next language
      // loads stays out of it. An edit made while a form saves this language is
      // put away too, even one that puts back the value from before the save.
      if (this.hasEdits() || this.editedSinceSent())
        drafts[from] = {
          model: JSON.parse(JSON.stringify(this.model)),
          pristine: this._druxtPristine,
        }

      const draft = drafts[this.lang]
      delete drafts[this.lang]
      this._druxtPristineLang = this.lang
      if (draft) {
        this._druxtPristine = draft.pristine
        this._druxtPristineVersion.value += 1
        this.model = draft.model
        this._druxtModelLang = this.lang
      } else {
        this._druxtPristine = undefined
        this._druxtPristineVersion.value += 1
      }
    },

    /**
     * Maps Vuex action to methods.
     */
    ...mapActions({
      getResource: 'druxt/getResource',
      getSchema: 'druxtSchema/get',
    }),
  },

  /** DruxtModule settings */
  druxt: {
    /**
     * Provides the available component naming options for the Druxt Wrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {string} context.mode - The Drupal display mode.
     * @param {object} context.schema - The DruxtSchema object.
     * @param {('view'|'form')} context.schemaType - Drupal display schema type, 'view' or 'form'.
     * @param {string} context.type - The JSON:API resource type.
     * @returns {ComponentOptions}
     */
    componentOptions: ({ mode, schema, schemaType, type }) => [
      // DruxtEntity[ResourceType][ViewMode][SchemaType]
      [
        (schema || {}).resourceType || type,
        ((schema || {}).config || {}).mode || mode,
        ((schema || {}).config || {}).schemaType || schemaType || 'view',
      ],

      // DruxtEntity[EntityType][ViewMode][SchemaType]
      [
        ((schema || {}).resourceType || type || '').split('--').shift(),
        ((schema || {}).config || {}).mode || mode,
        ((schema || {}).config || {}).schemaType || schemaType || 'view',
      ],

      // DruxtEntity[ViewMode]
      [((schema || {}).config || {}).mode || mode],
    ],

    /**
     * Fetches the Druxt schema object, with its field labels in the entity's
     * language.
     */
    async fetchConfig() {
      this.schemaError = undefined
      try {
        this.schema = await this.getSchema({
          resourceType: this.type,
          mode: this.mode,
          schemaType: this.schemaType || 'view',
          langcode: this.lang,
        })
      } catch (err) {
        // The entity renders without a schema either way, as one an earlier
        // fetch loaded can be for another display. A display Drupal doesn't
        // have is expected for some bundles, while any other failure is shown
        // in development.
        this.schema = null
        const missing = ['DRUXT_SCHEMA_MISSING', 'MODULE_NOT_FOUND'].includes(
          (err || {}).code,
        )
        if (!missing) this.schemaError = (err || {}).message || String(err)
      }
    },

    /**
     * Fetches the content entity JSON:API resource.
     *
     * @param {object} settings - The module settings object, including the resource query configuration.
     */
    async fetchData(settings) {
      if (!this.type) return

      if ((this.schemaType || 'view') === 'view' && !this.uuid && !this.value) {
        throw new Error('Missing required props: uuid.')
      }

      if (this.uuid && !this.value) {
        // Put-away edits belong to one entity. Drop them when the model holds
        // another entity.
        if ((this.model || {}).id && this.model.id !== this.uuid)
          this._druxtDrafts = {}
        this.switchLanguage()

        // A value the parent sets while the request is pending wins over the
        // response, and a language switch leaves it for the fetch the switch
        // starts. So does a change of uuid: the answer is for another entity.
        const value = this.value
        const lang = this.lang
        const uuid = this.uuid

        // Check if we need to bypass cache.
        let bypassCache = false
        if (typeof (settings.query || {}).bypassCache === 'boolean') {
          bypassCache = settings.query.bypassCache
        }

        // Build query.
        const query = this.getQuery(settings)

        // Execute the request.
        const resource = await this.getResource({
          id: this.uuid,
          prefix: lang,
          type: this.type,
          query,
          bypassCache,
        })
        if (this.value !== value || this.lang !== lang || this.uuid !== uuid)
          return

        // Drupal refused an entity this component already shows, as it does
        // after a sign-out. Throw to show the component's error state in place
        // of an empty entity.
        this._druxtRefused = !!(resource.error && !resource.data)
        if (this._druxtRefused && (this.model || {}).id === this.uuid) {
          const err = new Error(resource.error.message)
          err.response = { status: resource.error.statusCode }
          throw err
        }

        // Fetch once more, after this fetch settles, when a flush ran during
        // the request. The store did not keep the answer, which may be from
        // before the flush, such as a signed-in copy after a sign-out. Fetch
        // once more as well when the store has a newer copy that links to
        // other resources than the answer does. The answer's included
        // resources don't belong to that copy.
        const stored = this.storedEntity
        const answered = (resource.data || {}).id && !resource.error
        const relinked =
          !!stored &&
          !!answered &&
          linkageOf(stored) !== linkageOf(resource.data)
        if ((!stored && answered) || relinked) {
          if (!this._druxtFetchedAgain) {
            this._druxtFetchedAgain = true
            this.$nextTick(() => this.fetchAgain())
          }
        } else {
          this._druxtFetchedAgain = false
        }

        // Keep unsaved edits to this entity. A fetch that follows a change of
        // schema type or a flush must not replace them.
        if (
          (this.hasEdits() || this.editedSinceSent()) &&
          (this.model || {}).id === this.uuid
        )
          return

        // Use the store's copy when it has one. The answer can be older, as
        // when a flush overtook this request and the entity was stored again
        // afterwards.
        const entity = { ...(stored || resource.data || {}) }
        // The answer's included resources match the answer's links. A stored
        // copy with other links keeps the model's included resources until the
        // fetch that follows brings its own.
        entity.included = relinked
          ? (this.model || {}).id === this.uuid
            ? this.model.included
            : undefined
          : resource.included
        // The model is already this copy, because the store watcher took it
        // when the store stored it. Only the included resources need updating.
        if (
          pristineOf(entity) === this._druxtPristine &&
          (this.model || {}).id === this.uuid
        ) {
          if (
            JSON.stringify(this.model.included) !==
            JSON.stringify(entity.included)
          ) {
            this.$set(this.model, 'included', entity.included)
          }
          return
        }
        this.setModelFromStore(entity)
      }
    },

    /**
     * Provides propsData for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} context.fields - Entity fields based on the display mode.
     * @param {object} context.model - The model object.
     * @param {object} context.schema - The DruxtSchema object.
     * @returns {PropsData}
     */
    propsData: ({ fields, model, schema }) => ({
      entity: model,
      fields,
      schema,
      value: model,
    }),

    /**
     * Component settings.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} wrapperSettings - Settings provided by the wrapper component.
     * @returns {object} The merged module settings.
     */
    settings: (context, wrapperSettings) => {
      const { $druxt, settings } = context

      // Start with the `nuxt.config.js` `druxt.settings.entity` settings and
      // merge the Wrapper component settings on top.
      let mergedSettings = merge(
        ($druxt.settings || {}).entity || {},
        wrapperSettings || {},
        { arrayMerge: (dest, src) => src },
      )
      // Merge the DruxtEntity component `settings` property on top.
      mergedSettings = merge(mergedSettings || {}, settings || {}, {
        arrayMerge: (dest, src) => src,
      })

      // Evaluate the bypass cache function.
      if (typeof (mergedSettings.query || {}).bypassCache === 'function') {
        mergedSettings.query.bypassCache =
          !!mergedSettings.query.bypassCache(context)
      }

      // Currently only returning the query settings.
      return {
        query: mergedSettings.query || {},
      }
    },

    /**
     * Provides the scoped slots object for the Module render function.
     *
     * A scoped slot is provided for each field being rendered, as per the
     * current display mode.
     *
     * The `default` slot will also render all fields as per the
     * Drupal display mode configuration.
     *
     * @example <caption>DruxtEntity**ResourceType**.vue</caption> @lang vue
     * <template>
     *   <div>
     *     <slot name="content" />
     *     <slot :name="field_name" />
     *   </div>
     * </template>
     *
     * @param {Function} h - The Vue createElement function.
     * @return {ScopedSlots} The Scoped slots object.
     */
    slots(h) {
      const scopedSlots = {}

      if (!this.schema) {
        const display = `'${this.type}' in the '${this.mode}' ${this.schemaType === 'form' ? 'form' : 'view'} mode`
        const summary = this.schemaError
          ? `The display settings for ${display} couldn't be loaded`
          : `Missing display settings for ${display}`
        const description = this.schemaError
          ? [h('p', this.schemaError)]
          : [h('p', 'Create a Druxt theme component to render the entity.')]

        scopedSlots.debug = () =>
          h('DruxtDebug', { props: { summary } }, [
            h('div', description),
            !!this.component.options.length &&
              h('DruxtDevelTemplate', {
                props: { options: this.component.options },
              }),
            h('details', [
              h('summary', 'JSON:API resource'),
              h('pre', [h('code', [JSON.stringify(this.model, null, '  ')])]),
            ]),
          ])
        return scopedSlots
      }

      // Build scoped slots for each field.
      Object.entries(this.fields).map(([id, field]) => {
        scopedSlots[id] = (attrs) =>
          h('DruxtField', {
            attrs,
            key: id,
            props: field,
            on: {
              input: (value) => {
                const type = !field.relationship
                  ? 'attributes'
                  : 'relationships'
                // Set and delete through Vue, so Vue sees a field added to the
                // model or removed from it. A plain assignment or `delete`
                // would not update `dirty`.
                if (value) {
                  this.$set(this.model[type], id, value)
                } else if (this.model[type][id]) {
                  this.$delete(this.model[type], id)
                }
                /**
                 * Emitted with the updated entity when one of its fields
                 * changes, so `v-model` stays in step.
                 *
                 * @type {object}
                 */
                this.$emit('input', this.model)
              },
            },
            ref: id,
          })
      })

      // Build default slot.
      scopedSlots.default = (attrs) =>
        Object.entries(this.fields).map(([id]) => scopedSlots[id](attrs))

      return scopedSlots
    },

    /**
     * Druxt development template tool configuration.
     */
    template: {
      debug: '{ entity, schema }',
      mixins: {
        DruxtEntityMixin: 'druxt-entity',
      },
      druxt: {
        'query.//fields': ['name', 'path', 'title'],
        'query.//include': [],
        'query.//schema': true,
      },
    },
  },
}

/**
 * Provides the available naming options for the wrapper component.
 *
 * @typedef {array[]} ComponentOptions
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @example @lang js
 * [
 *   'DruxtEntity[ResourceType][DisplayMode][SchemaType][Langcode]',
 *   'DruxtEntity[ResourceType][DisplayMode][SchemaType]',
 *   'DruxtEntity[EntityType][DisplayMode][SchemaType][Langcode]',
 *   'DruxtEntity[EntityType][DisplayMode][SchemaType]',
 *   'DruxtEntity[ResourceType][DisplayMode][Langcode]',
 *   'DruxtEntity[ResourceType][DisplayMode]',
 *   'DruxtEntity[EntityType][DisplayMode][Langcode]',
 *   'DruxtEntity[EntityType][DisplayMode]',
 *   'DruxtEntity[ResourceType][Langcode]',
 *   'DruxtEntity[ResourceType]',
 *   'DruxtEntity[EntityType][Langcode]',
 *   'DruxtEntity[EntityType]',
 *   'DruxtEntity[DisplayMode][Langcode]',
 *   'DruxtEntity[DisplayMode]',
 * ]
 *
 * @example <caption>Article Node (default)</caption> @lang js
 * [
 *   'DruxtEntityNodeArticleDefaultViewEn',
 *   'DruxtEntityNodeArticleDefaultView',
 *   'DruxtEntityNodeDefaultViewEn',
 *   'DruxtEntityNodeDefaultView',
 *   'DruxtEntityNodeArticleDefaultEn',
 *   'DruxtEntityNodeArticleDefault',
 *   'DruxtEntityNodeDefaultEn',
 *   'DruxtEntityNodeDefault',
 *   'DruxtEntityNodeArticleEn',
 *   'DruxtEntityNodeArticle',
 *   'DruxtEntityNodeEn',
 *   'DruxtEntityNode',
 *   'DruxtEntityDefaultEn',
 *   'DruxtEntityDefault',
 * ]
 */

/**
 * Provides settings for the Entity module, via the `nuxt.config.js`
 * `druxt.entity`, the wrapper component `druxt` object or the DruxtEntity
 * component `settings` property.
 *
 * @typedef {object} ModuleSettings
 * @param {object} query - Entity query settings:
 * @param {(boolean|function)} query.bypassCache - Whether to pull the data from the Vuex store or from the JSON:API.
 * @param {(string[]|array[])} query.fields - An array or arrays of fields to filter from the JSON:API Resources.
 * @param {string[]} query.include - An array of relationships to include alongside the JSON:API Resource.
 * @param {boolean} query.schema - Whether to automatically detect fields to filter, per the Display mode.
 *
 * @example <caption>DruxtEntity Wrapper component</caption> @lang vue
 * <script>
 * export default {
 *   druxt: {
 *     query: {
 *       bypassCache: ({ $store }) => $store.$auth.loggedIn,
 *       fields: [['title'], ['user--user', ['display_name']]],
 *       include: ['uid'],
 *       schema: true,
 *     },
 *   },
 * }
 *
 * @example <caption>DruxtEntity component with settings</caption> @lang vue
 * <template>
 *   <DruxtEntity
 *     type="node--article"
 *     :uuid="uuid"
 *     :settings="{
 *       query: {
 *         bypassCache: true,
 *         fields: [['title'], ['user--user', ['display_name']]],
 *         include: ['uid'],
 *         schema: true,
 *       }
 *     }"
 *   />
 * </template>
 */

/**
 * Provides property data for use in the wrapper component.
 *
 * @typedef {object} PropsData
 * @param {object} entity - The Drupal Entity JSON:API resource data.
 * @param {object} fields - Drupal Entity Fields data.
 * @param {object} schema - DruxtJS Schema object.
 * @param {object} value - The Entity value.
 *
 * @example @lang js
 * {
 *   entity: {
 *     attributes: {},
 *     id: '43118086-cca5-4c62-b11e-f1d870050ebd',
 *     links: {},
 *     relationships: {},
 *     type: 'node--article',
 *   },
 *   fields: {
 *     body: {},
 *     field_media_image: {},
 *     field_tags: {},
 *   },
 *   schema: {
 *     config: {},
 *     fields: {},
 *     groups: {},
 *     id: 'node--article--default--view',
 *     resourceType: 'node--article',
 *   },
 *   value: {},
 * }
 */

/**
 * Provides scoped slots for use in the wrapper component.
 *
 * @typedef {object} ScopedSlots
 * @param {function} * - Slot per field.
 * @param {function} default - All fields per Display mode.
 *
 * @example <caption>DruxtEntity**ResourceType**.vue</caption> @lang vue
 * <template>
 *   <div>
 *     <slot name="content" />
 *     <slot :name="field_name" />
 *   </div>
 * </template>
 */
</script>
