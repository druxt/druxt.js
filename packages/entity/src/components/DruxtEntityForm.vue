<script>
import { default as DruxtEntity } from './DruxtEntity.vue'

/**
 * Merges the edits made while a save ran into the data Drupal returned.
 * Without the merge, the returned data would replace those edits.
 *
 * @param {object} saved - The resource data Drupal returned.
 * @param {object} sent - The model as it was sent.
 * @param {object} model - The model now.
 * @return {object} A copy of the saved data, with the fields edited since the save started taken from the model.
 */
const withLaterEdits = (saved, sent, model) => {
  const data = JSON.parse(JSON.stringify(saved))
  for (const part of ['attributes', 'relationships']) {
    // The field input handler deletes a field from the model when the editor
    // empties it. Delete it from the saved data too, or the save would bring
    // the old value back.
    for (const key of Object.keys(sent[part] || {})) {
      if (!(key in (model[part] || {})) && data[part]) delete data[part][key]
    }
    for (const [key, value] of Object.entries(model[part] || {})) {
      if (JSON.stringify(value) === JSON.stringify((sent[part] || {})[key]))
        continue
      data[part] = {
        ...(data[part] || {}),
        [key]: JSON.parse(JSON.stringify(value)),
      }
    }
  }
  return data
}

/**
 * The DruxtEntityForm component renders a Drupal Content Entity edit form by
 * JSON:API resource type, UUID, view mode and schema type.
 *
 * Fields are rendered as DruxtField components, based on the Drupal display
 * mode configuration.
 *
 * @example @lang vue
 * <DruxtEntityForm
 *   :type="resourceType"
 *   :uuid="uuid"
 *   :mode="displayMode"
 *   v-on:error="onError()"
 *   v-on:reset="onReset()"
 *   v-on:submit="onSubmit()"
 * />
 *
 * @example <caption>DruxtEntityForm Wrapper component boilerplate</caption> @lang vue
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
 * @example <caption>DruxtEntityForm default slot (template injection)</caption> @lang vue
 * <DruxtEntityForm type="">
 *   <template #default="{ entity }">
 *     <!-- Do whatever you want here -->
 *     <DruxtDebug :json="entity" />
 *   </template>
 * </DruxtEntity>
 *
 * @extends DruxtEntity
 * @see {@link ./DruxtEntity|DruxtEntity}
 * @see https://druxtjs.org/modules/entity
 */
export default {
  name: 'DruxtEntityForm',

  /**
   * @see {@link ./DruxtEntity|DruxtEntity}
   */
  extends: DruxtEntity,

  /**
   * Vue.js Properties.
   */
  props: {
    /**
     * Drupal display schema type, 'view' or 'form'.
     *
     * @type {('view'|'form')}
     * @default form
     */
    schemaType: {
      type: String,
      default: 'form',
    },
  },

  /**
   * Vue.js Data object.
   *
   * @property {object} response - The form submission response data.
   * @property {boolean} submitting - Whether the form is currently being submitted.
   */
  data: () => ({
    response: undefined,
    submitting: false,
  }),

  /**
   * Vue.js Computed properties.
   */
  computed: {
    /**
     * An array of errors if present in the form submission response data.
     *
     * @param {object} vm - The component ViewModel.
     * @param {object} vm.response - The form submission response data.
     * @return {object[]} The JSON:API errors from the form submission response, or `undefined`.
     */
    errors: ({ response }) => (response || {}).errors,
  },

  /**
   * Vue.js Watchers.
   */
  watch: {
    /**
     * Drops edits typed while another entity loads when `uuid` changes back
     * to the entity the model still holds.
     */
    uuid() {
      if (this.value !== undefined && this.value !== null) return
      if (!this.uuid || (this.model || {}).id !== this.uuid) return
      if (this.storedEntity && this.hasModelFields(this.storedEntity)) {
        this.setModelFromStore(this.entity)
      } else {
        const copy =
          typeof this._druxtPristine === 'string'
            ? JSON.parse(this._druxtPristine)
            : {}
        if (copy.id !== this.uuid) return
        // The copy keeps the language it loaded in, which a language change
        // made meanwhile hasn't loaded yet. A save waits for that language.
        const data = { ...copy, included: (this.model || {}).included }
        this.setPristine(data, this._druxtPristineLang)
        this.model = JSON.parse(JSON.stringify(data))
      }
    },
  },

  methods: {
    /**
     * Reset event handler:
     * - Sets `model` back to the stored entity, or to the pristine copy when
     *   the store holds none or holds a copy with fewer fields.
     * - Unsets `response` data.
     * - Emits `reset`.
     *
     * @return {(boolean|undefined)} `false` while the next language or another entity loads, because there is nothing to reset to yet.
     */
    onReset() {
      // Until this language loads, `entity` can still be the previous
      // language's model. A reset now would mark that model as this language's.
      if (this._druxtLoaded && this._druxtModelLang !== this.lang) return false
      // A parent's value is the model whatever the store has, so `entity` is
      // that value.
      const fromParent = this.value !== undefined && this.value !== null
      if (
        this.storedEntity &&
        (fromParent || this.hasModelFields(this.storedEntity))
      ) {
        this.setModelFromStore(this.entity)
      } else if (!fromParent && (this.uuid || this.storedEntity)) {
        // The store doesn't have the whole entity, as happens while it loads
        // again after a flush. Reset to the pristine copy instead. While
        // another entity loads, that copy is still the previous entity's, so it
        // is used only when its ID matches.
        const copy =
          typeof this._druxtPristine === 'string'
            ? JSON.parse(this._druxtPristine)
            : {}
        if (copy.id !== (this.uuid || (this.model || {}).id)) return false
        this.setModelFromStore({
          ...copy,
          included: (this.model || {}).included,
        })
      }
      this.response = undefined
      /**
       * Emitted once the form shows the stored entity again, without its
       * unsaved edits or the last submission's response. Not emitted while the
       * next language or another entity loads.
       */
      this.$emit('reset')
    },

    /**
     * Submit event handler:
     * - Sends data to backend via POST or PATCH.
     * - Catches errors.
     * - Emits `submit` or `error` event.
     *
     * @return {Promise<(boolean|undefined)>} `false` when nothing is sent: a save is already running, or the next language or another entity is still loading.
     */
    async onSubmit() {
      if (this.submitting) return false
      // After a language change, the model is still the previous language's
      // until this language loads. A save now would write it to this language.
      if (this._druxtLoaded && this._druxtModelLang !== this.lang) return false
      // While another entity loads, the model is still the previous entity's.
      // A save now would write to that entity.
      const fromParent = this.value !== undefined && this.value !== null
      if (
        !fromParent &&
        this.uuid &&
        (this.model || {}).id &&
        this.model.id !== this.uuid
      )
        return false
      this.submitting = true

      let method = 'createResource'
      if (this.model.id) {
        method = 'updateResource'
      }

      // Keep the language the form is submitted in. The form's language can
      // change while the request runs.
      const lang = this.lang
      // Keep a copy of the model as sent. An edit made while the request runs
      // is found by comparing the model with this copy.
      const sent = JSON.parse(JSON.stringify(this.model))
      // Record the running save. A language change during the save reads it
      // to find those edits and put them away.
      this._druxtSaving = { id: sent.id, lang, sent: this.pristineOf(sent) }

      try {
        // Send the request in the form's language, which is also where its
        // answer is stored. Send a copy of `sent` and not the model: the client
        // builds the request after a wait, and the model can change by then.
        this.response = await this.$druxt[method](
          JSON.parse(JSON.stringify(sent)),
          lang,
        )
        const resource = this.response.data.data
        // Store Drupal's answer, so every component that shows the entity shows
        // what was saved. No request from before the save can replace it.
        this.$store.dispatch('druxt/storeResource', {
          resource: { ...this.response.data },
          prefix: lang,
        })
        const stored = (
          ((this.$store.state.druxt.resources[resource.type] || {})[
            resource.id
          ] || {})[lang] || {}
        ).data
        const saved = stored || resource
        if ((this.model || {}).id !== sent.id) {
          // The form shows another entity now, so leave its model alone. The
          // answer is already in the store.
        } else if (this.lang === lang) {
          // The form still shows the saved language. Make the answer the model
          // and keep any edit made since the save started. After a language
          // change and back, the model can still be the other language's, and
          // then it doesn't hold edits to this one. A new entity's form has
          // not loaded an entity before its first save. Its model counts as
          // this language's.
          const model = this.model
          const inLang = !this._druxtLoaded || this._druxtModelLang === lang
          // Those edits are in the model when it is this language's. When it
          // isn't, the change to the other language put them away, and this
          // language has not loaded again since the change back. Either way,
          // the edits put away for this language are deleted.
          const drafts = this._druxtDrafts || {}
          const later = inLang ? model : (drafts[lang] || {}).model
          delete drafts[lang]
          this.setModelFromStore({ ...saved, included: model.included })
          if (later && this.pristineOf(later) !== this.pristineOf(sent)) {
            this.model = {
              ...withLaterEdits(saved, sent, later),
              included: later.included,
            }
          }
        } else if ((this._druxtDrafts || {})[lang]) {
          // The form shows another language now, and the saved language's
          // edits are put away. Rebuild them on what was saved, so that
          // language comes back with the saved data and any later edit.
          const draft = this._druxtDrafts[lang]
          if (this.pristineOf(draft.model) === this.pristineOf(sent)) {
            delete this._druxtDrafts[lang]
          } else {
            this._druxtDrafts[lang] = {
              model: {
                ...withLaterEdits(saved, sent, draft.model),
                included: draft.model.included,
              },
              pristine: this.pristineOf(saved),
            }
          }
        } else if (
          this._druxtLoaded &&
          this._druxtModelLang === lang &&
          this._druxtPristineLang === lang
        ) {
          // Another language is chosen but has not started loading, as happens
          // while a fetch waits out its delay. The form's model is still in the
          // saved language. Make what was saved the pristine copy, or the
          // language change would put the saved model away as unsaved edits.
          const model = this.model
          const edited = this.pristineOf(model) !== this.pristineOf(sent)
          this.setPristine(saved, lang)
          this.model = {
            ...(edited
              ? withLaterEdits(saved, sent, model)
              : JSON.parse(JSON.stringify(saved))),
            included: model.included,
          }
        }
        /**
         * Emitted with the saved JSON:API resource once Drupal accepts the
         * submission.
         *
         * @type {object}
         */
        this.$emit('submit', resource)
      } catch (err) {
        // Network-level failures reject without a response object.
        this.response = (err.response || {}).data
        /**
         * Emitted when the submission fails, with Drupal's JSON:API error
         * document, or `undefined` when no response arrived.
         *
         * @type {object}
         */
        this.$emit('error', this.response)
      }

      this._druxtSaving = undefined
      this.submitting = false
    },
  },

  druxt: {
    ...DruxtEntity.druxt,

    /**
     * Adds a `buttons` slot to the DruxtEntity scope slots.
     *
     * @param {Function} h - The Vue createElement function.
     * @return {object} The DruxtEntity scoped slots, with an added `buttons` slot and a default slot that appends the form buttons after the fields.
     */
    slots(h) {
      // Use DruxtEntity to build the Field based slots.
      const scopedSlots = DruxtEntity.druxt.slots.call(this, h)

      scopedSlots.buttons = (attrs) =>
        h('DruxtEntityFormButtons', {
          attrs,
          on: {
            reset: this.onReset,
            submit: this.onSubmit,
          },
          props: {
            schema: this.schema || {},
          },
          ref: 'buttons',
        })

      // Build default slot.
      scopedSlots.default = (attrs) => [
        ...Object.entries(this.fields).map(([id]) => scopedSlots[id](attrs)),
        scopedSlots.buttons(attrs),
      ]

      return scopedSlots
    },
  },
}
</script>
