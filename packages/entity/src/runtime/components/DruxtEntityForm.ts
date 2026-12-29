import { computed, defineComponent, getCurrentInstance, h, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, resolveDynamicComponent, useModel, watch } from 'vue'
import type { Component, PropType, Ref, VNodeChild } from 'vue'
import type { JsonApiError, JsonApiResource } from '@druxt/client'
import { entityAnchors } from '@druxt/core/anchors'
import { draftResource } from '@druxt/core/edit'
import type { DruxtDraft, DruxtDraftPayload } from '@druxt/core/edit'
import { useDruxtEditStore } from '@druxt/core/edit-store'
import type { DruxtEditingSettings } from '@druxt/core/edit-store'
import { isMapKey, ownValue } from '@druxt/core/routes'
import { useDruxtSettings } from '@druxt/core/settings'
import { flushGeneration, useDruxtStore } from '@druxt/core/store'
import { druxtModuleEmits, druxtModuleProps, useDruxtAnchors, useDruxtClasses, useDruxtDevtools, useDruxtModule } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'
import { entityContract, failureText } from '../contract'
import { DRUXT_ENTITY_FORM } from '../form'
import type { DruxtEntityFormContext, DruxtEntityFormStatus } from '../form'
import type { DruxtEntityModel, DruxtEntitySettings } from '../types'
import { labelFor } from '../field'
import { matchesField } from '../fields'
import { isEmpty } from '../query'

/** The code of the development error for a v-model whose type is not the form's. */
const DRUXT_E_FORM_TYPE = 'DRUXT_E04001'

/** The code development logs for a form display component with no widget and no field. The form skips it. */
const DRUXT_E_FORM_COMPONENT = 'DRUXT_E04006'

// Counts the forms created. Each form names itself to its draft by the count, so a new entity's draft is its own.
// The count is never rendered, so the server and the browser need not agree. Unlike useId(), it repeats on no page.
let forms = 0

// The skipped components already warned about. Each is warned about once for each process.
const warnedComponents = new Set<string>()

/** Makes a deep copy of plain data, so a snapshot never shares an object with the model. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** A value as JSON, with `null` for none. It is compared to tell whether the value changed. */
const asJson = (value: unknown): string => JSON.stringify(value ?? null)

/**
 * The DruxtEntityForm component renders a Drupal entity's form display, and saves the entity to Drupal.
 *
 * It loads the form display's schema and, given a `uuid`, the entity, as DruxtEntity does. It renders each field's
 * widget through DruxtField, then the buttons. Without a `uuid` or a v-model value, it starts a new entity.
 *
 * Submitting saves the entity through the Druxt client, as the signed-in user: a POST for a new entity, a PATCH for
 * one with an id.
 *
 * - The client sends the browser's token itself, through the site's proxy when it has one. So no token is ever in the
 *   markup or the payload.
 * - A new entity sends every value it holds. A saved one sends the values that changed. Neither depends on whether the
 *   display shows the field, so a value set through v-model or by a wrapper is saved.
 * - The form saves to its `type`'s endpoint. So a v-model of another type is never saved, and development logs
 *   `DRUXT_E04001`.
 * - Without a form display, it renders no buttons and saves nothing.
 *
 * The form keeps its edits in the entity's draft in the edit store, `useDruxtEditStore()`. Every editor of the entity
 * shares the draft: an inline editor's change to a field shows in the form, and the form's change shows in the
 * editor.
 *
 * - The save goes through the draft's destination, which is Drupal's JSON:API by default, with the form's client. It
 *   fires the `druxt:edit:save` app hook.
 * - A reset discards the draft's edits and fires `druxt:edit:cancel`.
 *
 * What a save does:
 *
 * - A save that succeeds puts the saved entity in the Druxt store, so a DruxtEntity of the same entity on the page
 *   renders it. It sets the entity on the v-model and emits `submit` with it.
 * - An edit made while the save ran stays in the draft. The form shows it over the saved entity, and the next save
 *   sends it.
 * - A destination that stages the change elsewhere answers no entity. The edits stay in place, the form's status
 *   reads `Staged`, and it emits `submit` with `undefined`.
 * - A save that fails keeps Drupal's response and emits `error` with it, or with `undefined` when no response came
 *   back. Its JSON:API errors are the form's `v-model:errors`, and each reaches the field it names.
 * - An empty required field stops the save before anything is sent. The form emits `error` with a document of the
 *   required fields' errors, as Drupal words them.
 * - A failure that doesn't name a field shows as the form error. That is the standard text for the response's
 *   status, such as `Forbidden`, or `Request failed`.
 *
 * Reset restores the entity as it was loaded or last saved, and clears the errors. A save by another editor of the
 * entity's draft counts as its last save.
 *
 * Without a wrapper, the form renders `<form class="druxt-entity-form">`, with `aria-busy="true"` while it saves. It
 * holds, in order:
 *
 * - `div.druxt-form__alert`: the form error, with `role="alert"`, focused when it appears.
 * - One `druxt-form__widget druxt-form__widget--<kind>` for each field, described below.
 * - The Submit and Reset buttons, DruxtEntityFormButtons, disabled while the form saves.
 * - `span.druxt-form__status`, with `role="status"`. It is empty, or `Unsaved changes` while the draft holds edits,
 *   then `Saving…` while it saves, `Saved` with `druxt-form__status--saved`, `Staged` when the destination staged the
 *   change elsewhere, `Not saved`, or `Reset`.
 *
 * A field's widget is a `<div>` that holds the label, the control, the field's description
 * (`p.druxt-form__description`) and its errors (`p.druxt-form__error`).
 *
 * - It is a `<fieldset>` with a `<legend>` when it holds several controls. Examples are a link's URL and text, a
 *   reference's nested form, and one control per value of a field that allows several.
 * - The control names the description and the errors with `aria-describedby`.
 * - The control carries `aria-invalid="true"` with an error, and `required` for a required field.
 *
 * A reference field renders the referenced entity's form in a `<details>`. That form is a `<div>`, never a second
 * `<form>`, and has no buttons of its own. The outer form saves its own entity only.
 *
 * A field that allows several values renders one control per value, and one more while its cardinality allows
 * another. Adding, removing and reordering values come in 2.1.
 *
 * A template ref to the form has `dirty`, which says whether its draft holds unsaved edits. It stays `false` for a
 * form bound with v-model, whose parent holds the data, and for a new entity before its first save.
 *
 * A wrapper component with one root element receives the form's attributes: its classes, `aria-busy` and the `submit`
 * and `reset` listeners. So a wrapper makes its root a `<form>`. A wrapper can call `useDruxtEntityForm()` for the
 * save, the reset and the state.
 *
 * @slot default { entity, fields, schema, langcode, modelValue } - The form error, every field's widget in the display's order, the buttons and the status. A template used in place of a wrapper component receives the wrapper's props.
 * @slot [field] - One slot per field in the display, named by its id, rendering DruxtField with the field's schema, value and errors.
 * @slot buttons - The buttons, DruxtEntityFormButtons, given the schema and whether the form is saving.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example <caption>A new article</caption> @lang vue
 * <DruxtEntityForm type="node--article" @submit="onSubmit" @error="onError" />
 *
 * @example <caption>Edit an entity, with its errors bound</caption> @lang vue
 * <DruxtEntityForm v-model="entity" v-model:errors="errors" type="node--article" :uuid="uuid" />
 *
 * @example <caption>DruxtEntityForm wrapper component boilerplate</caption> @lang vue
 * <script setup lang="ts">
 * defineProps(druxtEntityProps)
 * const { submitting } = useDruxtEntityForm()
 * </script>
 *
 * <template>
 *   <form>
 *     <slot name="title" />
 *     <slot name="body" />
 *     <slot name="buttons" />
 *   </form>
 * </template>
 */
export default defineComponent({
  name: 'DruxtEntityForm',

  /** The entity to edit, and the errors of the last save. Core's module props are here too. */
  props: {
    ...druxtModuleProps,
    /**
     * The JSON:API resource type.
     *
     * @example @lang vue
     * <DruxtEntityForm type="node--page" />
     */
    type: { type: String, required: true },
    /** The entity's UUID. Without one, or a v-model value, the form starts a new entity. */
    uuid: { type: String, default: undefined },
    /** The Drupal form mode, such as `default`. A mode with no form display uses `default`. */
    mode: { type: String, default: 'default' },
    /** The Drupal display schema type. `form` when not set. `view` previews the unsaved edits in the view display. */
    schemaType: { type: String, default: undefined },
    /** Settings merged over `druxt.entity` and the wrapper's `druxt` settings. */
    settings: { type: Object as PropType<Partial<DruxtEntitySettings>>, default: undefined },
    /**
     * The JSON:API errors of the last save: `v-model:errors`.
     *
     * It is a new array after each save. It is empty after a successful save or a reset, and once another entity or
     * translation loads.
     */
    errors: { type: Array as PropType<JsonApiError[]>, default: undefined },
  },

  // Spread into a new array, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits, 'update:errors', 'submit', 'error', 'reset'],

  setup(props, { emit, expose }) {
    const classes = useDruxtClasses()
    const anchors = useDruxtAnchors()
    const devtools = useDruxtDevtools()
    // The steps the fields run before a save, such as a picker creating the terms it offered.
    const steps = new Set<Parameters<NonNullable<DruxtEntityFormContext['beforeSave']>>[0]>()
    // A form inside another form's field renders a `<div>` with the entity's widgets. It has no buttons and no status.
    const nested = !!inject(DRUXT_ENTITY_FORM, undefined)
    const errors = useModel(props, 'errors') as Ref<JsonApiError[] | undefined>
    const contract = entityContract({ props, schemaType: 'form', errors: () => errors.value })
    const { model, schema } = contract

    /** The entity as it was loaded or last saved. A reset restores it. */
    const saved = ref<DruxtEntityModel | undefined>()
    // The entity's draft, which the form shares with every other editor of the entity.
    const edits = useDruxtEditStore()
    // The store of what Drupal answered. A sign-in or a sign-out clears it.
    const coreStore = useDruxtStore()
    // How the form names itself to the draft. With the name, it skips its own changes and applies another editor's.
    // A new entity's draft is the form's own until it is saved and has an id.
    const local = String(++forms)
    const origin = `DruxtEntityForm:${local}`
    const key = ref<string>()
    const draft = computed(() => (key.value ? edits.drafts[key.value] : undefined))
    // What a template ref reads: `dirty`, for a page's unsaved changes notice, as in 1.x. There it stayed `false` for
    // a form bound with v-model, whose parent holds the data, and for a new entity before its first save.
    expose({ dirty: computed(() => (props.modelValue === undefined || props.modelValue === null) && !!draft.value?.pristine.id && draft.value.dirty.length > 0) })
    // The form holds the draft it shows, so a batch save knows a new entity's draft is still on the page.
    // The watcher runs at once, so a save-all in the same tick already sees the hold.
    watch(key, (next, before) => {
      if (before) edits.release(before, origin)
      if (next) edits.hold(next, origin)
    }, { flush: 'sync' })
    // A new entity's draft goes with its form. Nothing can find it again, so a batch save never creates it. A saved
    // entity's draft goes too when the site sets `druxt.editing.persistDrafts: false`. Either stays while another
    // editor, such as a second form, still shows it.
    const druxtSettings = useDruxtSettings()
    // Whether the form has left the page, and its draft as it was then.
    let gone = false
    let left: DruxtDraft | undefined
    onBeforeUnmount(() => {
      const current = draft.value
      gone = true
      left = current
      if (!key.value) return
      const shown = edits.release(key.value, origin)
      const persist = (druxtSettings.editing as DruxtEditingSettings | undefined)?.persistDrafts !== false
      if (current && !shown && (!current.pristine.id || !persist)) edits.close(key.value)
    })
    // Whether the form runs its own steps before the draft's save, such as creating a picker's new terms.
    const preparing = ref(false)
    // Whether a step sets a value of its own now, such as the id of a term it created.
    let applying = false
    const apply = (change: () => void) => {
      applying = true
      try {
        change()
      } finally {
        applying = false
      }
    }
    /** Whether a save runs. That is the form's steps, or the draft's write, whichever editor started it. */
    const submitting = computed({
      get: () => preparing.value || draft.value?.status === 'saving',
      set: (value: boolean) => {
        preparing.value = value
      },
    })
    const response = ref<unknown>()
    const status = ref<DruxtEntityFormStatus>('idle')
    /** The form error: the text of a failure that doesn't name a field. */
    const failure = ref<string | undefined>()

    // The module context, read from the hooks. The save and the reset use it outside them.
    let context: DruxtModuleContext | undefined
    const keep = (ctx: DruxtModuleContext) => {
      context = ctx
    }

    // The type, uuid and language the form's entity was last loaded for. While they differ from the form's, another
    // entity or another translation loads, and the model is still the previous one's.
    let loadedFor: string | undefined
    const identity = () => JSON.stringify([props.type, props.uuid || null, context?.lang.value || null])
    // What a save is for: the identity, and the id of an entity the parent gives through v-model. A parent can give
    // another entity of the same type with no uuid prop, and the save of the one before must not land on it. An edit
    // of the same entity keeps its id.
    const submission = () => JSON.stringify([identity(), (props.modelValue as { id?: unknown } | null | undefined)?.id ?? null])
    const loading = () => loadedFor !== undefined && loadedFor !== identity()

    // A model the form sets itself, when it saves or resets, keeps its status. An edit makes the form idle again.
    let setting = false
    const setModel = (entity: DruxtEntityModel) => {
      if (!context) return
      setting = true
      try {
        contract.commit(context, entity)
      } finally {
        setting = false
      }
    }
    const record = (entity: DruxtEntityModel) => {
      if (!setting && (status.value === 'saved' || status.value === 'staged' || status.value === 'reset')) status.value = 'idle'
      // An edit goes to the draft. A model of another entity, as when a new uuid loads, is not this draft's. Input
      // typed while another entity loads belongs to neither entity, so it never reaches the draft. Input typed while
      // the same entity is read again, as after a cache clear, does. The read's own answer is not an edit.
      if (setting || loading() || contract.settingLoaded()) return
      // A sign-in or a sign-out closed the draft while the fields' steps run. What a step sets then is on screen for
      // the next edit or submit, and doesn't open the draft again. What a person types meanwhile is an edit, and does.
      if (applying && !draft.value) return
      const current = liveDraft()
      if (current && entity.type === current.type && (entity.id || undefined) === current.id) edits.update(current.key, entity, origin)
    }
    watch(model, record, { flush: 'sync' })
    // A component can also set a value in place, as in `model.value.attributes.title = 'About'`. The entities the
    // model includes are not the form's to save, and are not followed. A model set as a whole is recorded above.
    watch(() => [model.value.attributes, model.value.relationships], (values, before) => {
      if (values.every((value, i) => value === before[i])) record(model.value)
    }, { deep: true, flush: 'sync' })

    /**
     * Moves the form's own copy on to the draft's pristine values, for each field whose value on screen is the pristine
     * one. A save by any editor makes what it sent pristine, and a later change of it is an edit again.
     *
     * It moves on for each field the save sent too. One that shows another value was changed while the save was out,
     * such as set back to its old value, and is an edit of what was saved.
     *
     * Any other field that shows another value keeps the copy it was loaded with, such as a revision id only the draft
     * has a newer one of.
     *
     * @param sent - What the save sent, when a save made the values pristine.
     */
    const followPristine = (sent?: DruxtDraftPayload) => {
      const copyOf = saved.value
      const pristine = draft.value?.pristine
      if (!copyOf?.id || pristine?.id !== copyOf.id || model.value.id !== copyOf.id) return
      const moved = (part: 'attributes' | 'relationships') => {
        const own = copyOf[part] as Record<string, unknown> | undefined
        const shown = model.value[part] as Record<string, unknown> | undefined
        const text = (value: unknown) => asJson(part === 'relationships' ? (value as { data?: unknown } | undefined)?.data : value)
        return Object.entries(pristine[part] || {}).filter(([id, value]) => isMapKey(id) && (text(value) === text(ownValue(shown, id)) || Object.hasOwn(sent?.[part] || {}, id)) && text(value) !== text(ownValue(own, id)))
          .map(([id, value]) => [id, copy((text(value) === text(ownValue(shown, id)) ? ownValue(shown, id) : value) ?? value ?? null)] as const)
      }
      const attributes = moved('attributes')
      const relationships = moved('relationships')
      if (!attributes.length && !relationships.length) return
      saved.value = {
        ...copyOf,
        attributes: { ...copyOf.attributes, ...Object.fromEntries(attributes) },
        relationships: { ...copyOf.relationships, ...Object.fromEntries(relationships) } as DruxtEntityModel['relationships'],
      }
    }
    watch(draft, (next, before) => {
      // The draft has its write in flight until the answer makes what it sent pristine.
      if (next?.pristine !== before?.pristine) followPristine(next && before?.key === next.key && !next.pending ? before.pending?.payload : undefined)
    }, { flush: 'sync' })

    /**
     * Sets the draft's values on the model where they differ. Those are edits that survived a navigation, or another
     * editor's.
     *
     * Fields only the model holds, such as a relationship never loaded, stay as they are.
     */
    const applyDraft = () => {
      const current = draft.value
      if (!current) return
      const resource = draftResource(current)
      const attributes = { ...model.value.attributes }
      const relationships = { ...model.value.relationships } as Record<string, unknown>
      let changed = false
      // A field's id is Drupal's own name. The entity can hold nothing under one such as `__proto__`, so an edit of
      // it is not set. Any other is read as the entity's own: every object inherits a member for `constructor`.
      for (const [id, value] of Object.entries(resource.attributes || {})) {
        if (!isMapKey(id) || asJson(value) === asJson(ownValue(attributes, id))) continue
        attributes[id] = value
        changed = true
      }
      for (const [id, value] of Object.entries(resource.relationships || {})) {
        if (!isMapKey(id)) continue
        const data = (value as { data?: unknown }).data
        const held = ownValue(relationships, id) as { data?: unknown } | undefined
        if (asJson(data) === asJson(held?.data)) continue
        relationships[id] = { ...held, data }
        changed = true
      }
      if (changed) setModel({ ...model.value, attributes, relationships: relationships as DruxtEntityModel['relationships'] })
      followPristine()
    }
    // Another editor's change arrives as a new revision of the same draft. Opening a draft applies its edits itself.
    watch(() => [key.value, draft.value?.revision] as const, ([next, revision], [before]) => {
      if (next === before && revision !== undefined && draft.value && draft.value.origin !== origin) applyDraft()
    })

    /**
     * Opens the entity's draft, from the entity as it was loaded or last saved.
     *
     * A draft that already holds edits, from before a navigation or from another editor, keeps them, and the form
     * shows them.
     */
    const openDraft = (ctx: DruxtModuleContext) => {
      startDraft(ctx)
      applyDraft()
    }
    /** Opens the entity's draft and leaves the model as it is. */
    const startDraft = (ctx: DruxtModuleContext) => {
      // A form that left the page shows no draft. A read that ends after it opens none.
      if (gone) return
      const entity = saved.value || model.value
      const langcode = entity.attributes?.langcode
      key.value = edits.open({
        type: props.type,
        ...(entity.id ? { id: entity.id } : { local }),
        ...(typeof langcode === 'string' ? { langcode } : {}),
      }, { ...entity, type: props.type }, { prefix: ctx.lang.value })
      // Held again though the key is the same: closing a draft forgets who held it.
      edits.hold(key.value, origin)
    }
    // How many times the form's draft was closed under it.
    let closures = 0
    watch(draft, (next, before) => {
      if (!next && before && before.key === key.value) closures++
    }, { flush: 'sync' })
    /**
     * Gets the form's draft for an edit or a save, and opens it again when it was closed under the form.
     *
     * A sign-in or a sign-out closes every draft. One that opens again starts from the entity as it was loaded or
     * last saved, and the edit or the save puts the values on screen in it. Nothing else opens it, so a closed draft
     * never comes back by itself.
     */
    const liveDraft = () => {
      if (key.value && !draft.value && context) startDraft(context)
      return draft.value
    }
    // When the type and uuid change back to the entity the form holds, before another entity arrived, the form shows
    // that entity as it was loaded or last saved, with its draft's edits. Input typed in between is dropped.
    watch(identity, (next) => {
      if (next !== loadedFor || !saved.value) return
      setModel(copy(saved.value))
      applyDraft()
    })
    // The form follows the store, as 1.x's did, by extending DruxtEntity.
    //
    // - A newer copy the store gets, such as another reader's, shows while the form has no unsaved edits.
    // - A cache clear, such as a sign-in's, reads the entity again as the next visitor. Its draft's edits stay on it.
    // - A form the parent gives a value to is the parent's, and is left alone.
    //
    // This runs in the browser only.
    if (import.meta.client) {
      const stored = () => {
        const entity = saved.value
        if (!entity?.id || !context || props.modelValue) return undefined
        return coreStore.peekResource({ type: entity.type || props.type, id: entity.id, prefix: context.lang.value })
      }
      // A sign-in or a sign-out clears the store and then closes the draft. The entity is read again, and the edits of
      // the user before end here: the form shows the entity without them until the answer arrives. A new entity, or
      // one the parent gave, is not read again and keeps its values.
      watch(draft, (next, before) => {
        if (next || !before || before.key !== key.value || !saved.value?.id || props.modelValue || stored()) return
        setModel(copy(saved.value))
      }, { flush: 'sync' })
      watch(stored, (resource, before) => {
        if (!before || !context || loading()) return
        if (!resource) {
          void contract.reread(context)
          return
        }
        if (resource === before || submitting.value || draft.value?.dirty.length) return
        const current = model.value
        if (current.id !== resource.id) return
        // The fields the model has. A copy with fewer, as a collection read with a sparse fieldset stores, is not the
        // whole entity.
        const names = (values: Record<string, unknown> | undefined) => Object.keys(values || {})
        const has = (values: Record<string, unknown> | undefined, list: string[]) => list.every((name) => !!values && Object.hasOwn(values, name))
        const attributes = names(current.attributes)
        const relationships = names(current.relationships)
        if (!has(resource.attributes, attributes) || !has(resource.relationships, relationships)) return
        const pick = (values: Record<string, unknown> | undefined, list: string[]) => Object.fromEntries(list.map((name) => [name, values![name]]))
        const next = copy({ ...current, attributes: pick(resource.attributes, attributes), relationships: pick(resource.relationships, relationships) }) as DruxtEntityModel
        if (asJson([next.attributes, next.relationships]) === asJson([current.attributes, current.relationships])) return
        saved.value = copy(next)
        setModel(next)
        openDraft(context)
      })
    }

    // A restored form opens its draft once mounted.
    const instance = getCurrentInstance()
    let restored: DruxtModuleContext | undefined
    onMounted(() => {
      if (restored) openDraft(restored)
      restored = undefined
    })
    // The form's errors are the draft's, keyed by their pointer, for any editor that reads them.
    watch(errors, (list) => {
      if (key.value) edits.setErrors(key.value, list)
    })

    /** Whether a value is an item with nothing in it: a formatted text with no text, or a link with no URL. */
    const emptied = (value: unknown): boolean => {
      const items = Array.isArray(value) ? value : [value]
      return items.length > 0 && items.every((item) => {
        if (typeof item !== 'object' || item === null) return false
        const { value: text, uri } = item as { value?: unknown, uri?: unknown }
        if ('uri' in item) return typeof uri !== 'string' || !uri.trim()
        return 'value' in item && (typeof text !== 'string' || !text.trim())
      })
    }

    /**
     * Gets the errors for the required fields left empty, as Drupal words them. Each names its field.
     *
     * The form sets `novalidate` and checks them itself. So a required control the browser cannot show, such as one
     * inside a closed `<details>`, never stops the save without a message.
     */
    const requiredErrors = (): JsonApiError[] => (schema.value?.fields || [])
      // A field the form cannot hold, such as one named `__proto__`, is not shown, so it is not asked for.
      .filter((field) => field.type !== null && field.required && isMapKey(field.id))
      .flatMap((field) => {
        const relationship = !!field.settings?.storage?.target_type || !!ownValue(model.value.relationships, field.id)
        const value = relationship ? ownValue(model.value.relationships, field.id) : ownValue(model.value.attributes, field.id)
        if (!isEmpty(value) && !emptied(value)) return []
        const label = labelFor(field, 'form', { entityType: schema.value?.config.entityType }).text || field.id
        return [{ status: '422', title: 'Unprocessable Content', detail: `${label} field is required.`, source: { pointer: `/data/${relationship ? 'relationships' : 'attributes'}/${field.id}` } }]
      })

    /** The ids of the fields the form display shows. A JSON:API error can name one of them. */
    const fieldIds = (): string[] => (schema.value?.fields || []).filter((field) => field.type !== null).map((field) => field.id)

    /**
     * The ids of the fields a save may send: the display's, and each other field whose value the site set.
     *
     * A field of a saved entity that the display does not show is sent only when it differs from the form's own copy.
     * That copy can be older than the draft's, whose entity another editor read or saved since. So its old revision
     * id is never sent as a change.
     */
    const sendable = (): string[] => {
      const { attributes, relationships } = model.value
      const before = saved.value?.id ? saved.value : undefined
      const changed = (part: 'attributes' | 'relationships', values: Record<string, unknown> | undefined) => Object.entries(values || {})
        .filter(([id, value]) => !before || asJson(value) !== asJson(ownValue(before[part] as Record<string, unknown> | undefined, id)))
        .map(([id]) => id)
      return [...new Set([...fieldIds(), ...changed('attributes', attributes), ...changed('relationships', relationships)])]
    }

    const submit = async (): Promise<JsonApiResource | false | undefined> => {
      // There is nothing to save without a form display, and nothing is saved while a save runs.
      if (submitting.value || !context || !schema.value) return false
      // While another entity loads, the model is still the previous entity's. A save now would write to that entity.
      if (loading()) return false
      // The save endpoint follows the `type` prop. A model of another type is the parent's mistake, and is never
      // saved.
      if (model.value.type && model.value.type !== props.type) {
        if (import.meta.dev) console.error(`[druxt] ${DRUXT_E_FORM_TYPE}: DruxtEntityForm's v-model is a ${model.value.type}, but its type is ${props.type}. The form saves to its type's endpoint, so it did not save. Give the form the model's type, or a model of its type.`)
        return false
      }
      const ctx = context
      // Required fields are checked first. An empty one is its field's error, and nothing is sent. The page is told
      // as it is of a save Drupal refuses, with the errors in a document shaped as Drupal's: 1.x sent the request, and
      // emitted `error` with the answer.
      const missing = requiredErrors()
      if (missing.length) {
        errors.value = missing
        failure.value = undefined
        status.value = 'error'
        emit('error', { errors: missing })
        return undefined
      }
      submitting.value = true
      status.value = 'idle'
      // Cleared first, so a repeated failure appears again, and is announced and focused again.
      failure.value = undefined
      // The entity and the language the save is for, as the form was submitted.
      const savedFor = submission()
      // The draft gets the values on screen before the steps run. A draft that opens again here has none of them.
      if (!key.value) openDraft(ctx)
      if (liveDraft()) edits.update(key.value!, model.value, origin)
      const closedBefore = closures
      try {
        // The fields' own steps, such as creating a picker's new terms. An error stops the save.
        const stepErrors = (await Promise.all([...steps].map((step) => step(() => closures !== closedBefore, apply)))).flat()
        // The form moved to another entity or translation while the steps ran. Its model and draft may still be the
        // submitted entity's, and the language the next one's, so nothing is saved.
        if (submission() !== savedFor || loading()) return false
        // A sign-in or a sign-out closed the draft while the steps ran. What was submitted was the user's before it.
        if (closures !== closedBefore) return false
        // The form left the page while the steps ran. Its draft may have been closed, or changed by a newer form of
        // the entity, whose edits this model lacks. Then nothing is saved.
        if (gone && (!left || edits.drafts[left.key] !== left)) return false
        if (stepErrors.length) {
          errors.value = stepErrors
          status.value = 'error'
          // The page is told as it is of an empty required field.
          emit('error', { errors: stepErrors })
          return undefined
        }
        edits.update(key.value!, model.value, origin)
        // The save goes through the draft's destination, with the form's client, so the write carries its
        // credentials. A saved entity sends the fields that changed since it was loaded or last saved. A new entity
        // sends every field it holds.
        const existing = !!draft.value?.pristine.id
        const since = flushGeneration(coreStore)
        const outcome = await edits.save(key.value!, { client: ctx.client, prefix: ctx.lang.value, fields: sendable(), origin })
        // Nothing was sent: another save of the draft runs, or the draft was closed while its destination decided.
        if (outcome.skipped === 'saving' || outcome.skipped === 'missing') return false
        // The form moved to another entity, or to another translation, while the save was out. Its answer is in the
        // store for any reader of the entity it was for. The entity on screen now is left alone: its model, its
        // saved copy, its errors and its status.
        if (submission() !== savedFor) return outcome.ok && outcome.data ? (outcome.data as JsonApiResource) : undefined
        // A sign-in or a sign-out cleared the store and closed the draft while the write was out. The answer is the
        // user's before it, and the form reads its entity again as the visitor now is. A new entity takes the answer,
        // because without its id the next save would create it again.
        if (existing && closures !== closedBefore && since !== flushGeneration(coreStore)) return outcome.ok && outcome.data ? (outcome.data as JsonApiResource) : undefined
        if (outcome.ok && outcome.data) {
          key.value = outcome.key
          const data = outcome.data as JsonApiResource
          const entity: DruxtEntityModel = { ...copy(data), ...(model.value.included ? { included: model.value.included } : {}) } as DruxtEntityModel
          setModel(entity)
          saved.value = copy(entity)
          // Drupal's answer is the entity as saved. An edit made while the write ran is still the draft's, and shows
          // over it, so the next save sends it.
          applyDraft()
          response.value = outcome.response
          // A new array, so the fields built from the errors are built again.
          errors.value = []
          failure.value = undefined
          status.value = 'saved'
          emit('submit', data)
          return data
        }
        // A destination that stages the change elsewhere answers no entity. The draft keeps its edits, because Drupal
        // doesn't hold them, and the form says it staged them.
        if (outcome.ok) {
          response.value = outcome.response
          errors.value = []
          status.value = 'staged'
          emit('submit', undefined)
          return undefined
        }
        const document = outcome.response as { errors?: unknown } | undefined
        response.value = document
        const list = [...outcome.errors] as JsonApiError[]
        errors.value = list
        const ids = fieldIds()
        const unmatched = !list.length || list.some((error) => !ids.some((id) => matchesField(error, id)))
        failure.value = unmatched ? failureText({ statusCode: outcome.statusCode, network: outcome.network }) : undefined
        status.value = 'error'
        emit('error', document)
        return undefined
      } finally {
        submitting.value = false
      }
    }

    const reset = (): void => {
      // While another entity loads, the model and the draft are still the previous entity's. A reset then would
      // discard that entity's edits, and put it back on screen.
      if (loading()) return
      if (key.value) edits.discard(key.value, origin)
      setModel(copy(saved.value || { attributes: {}, relationships: {}, type: props.type }))
      // The discarded draft is the entity as last saved by any of its editors, which can be newer than the form's copy.
      applyDraft()
      response.value = undefined
      errors.value = []
      failure.value = undefined
      status.value = 'reset'
      emit('reset')
    }

    provide(DRUXT_ENTITY_FORM, {
      submit,
      reset,
      submitting,
      errors,
      response,
      model: computed({
        get: () => model.value,
        // A component's change to the entity is an edit, as the parent's v-model and the fields' are. It goes to the
        // draft. Only a save, a reset or a draft's change sets the model through setModel().
        set: (entity) => {
          if (entity && context) contract.commit(context, entity)
        },
      }),
      status,
      saved: computed(() => saved.value),
      beforeSave: (step) => {
        steps.add(step)
        return () => steps.delete(step)
      },
    })

    // The form error takes the focus when it appears, so a keyboard or screen reader user lands on it.
    let alert: HTMLElement | null = null
    watch(failure, async (text) => {
      if (!text || !import.meta.client) return
      await nextTick()
      alert?.focus()
    })

    const statusText = (): string => {
      if (submitting.value) return 'Saving…'
      if (status.value === 'saved') return 'Saved'
      if (status.value === 'staged') return 'Staged'
      if (status.value === 'reset') return 'Reset'
      if (status.value === 'error') return 'Not saved'
      // The draft holds edits: the form's own, another editor's, or ones kept from before a navigation.
      if (draft.value?.dirty.length) return 'Unsaved changes'
      return ''
    }
    const classAttr = (names: string[]) => (names.length ? { class: names } : {})
    const part = (name: 'alert' | 'status', variant?: string) => classAttr(classes({ element: 'form', part: name, variant, type: props.type, mode: props.mode }))

    const onSubmit = (event: Event) => {
      event.preventDefault()
      submit()
    }
    const onReset = (event: Event) => {
      event.preventDefault()
      reset()
    }

    /**
     * The hooks DruxtEntityForm gives `useDruxtModule()`: `entityContract()`'s, with the draft, the buttons, the form
     * error and the status.
     */
    const module: DruxtModuleContract = {
      ...contract,

      /**
       * Loads the form display's schema, as DruxtEntity does for a view.
       *
       * Development names each component of the display that has no widget and no field, which the form skips.
       */
      async fetchConfig(ctx, run) {
        keep(ctx)
        await contract.fetchConfig!(ctx, run)
        // A component with no widget and no field, such as a module's extra field, has nothing to edit. It is
        // skipped, and development names it.
        if (!import.meta.dev) return
        for (const field of schema.value?.fields || []) {
          if (field.type !== null || field.label?.text) continue
          const title = `Skipped ${field.id} in the ${schema.value!.id} form display: it has no widget and no field.`
          const detail = 'Drupal lists it among the display\'s components, such as a module\'s extra field, but JSON:API has no value for it. A DruxtEntityForm wrapper component can render it.'
          devtools.note(ctx, { kind: `form-component-skipped:${field.id}`, title, detail })
          if (!warnedComponents.has(`${schema.value!.id}:${field.id}`)) {
            warnedComponents.add(`${schema.value!.id}:${field.id}`)
            console.warn(`[druxt] ${DRUXT_E_FORM_COMPONENT}: ${title} ${detail}`)
          }
        }
      },

      /**
       * Loads the entity, as DruxtEntity does, and keeps a copy for a reset.
       *
       * @param ctx - The module context: the language, the client and the model.
       * @param settings - The merged settings, whose `query` names the fields and includes to ask for.
       * @param run - This run of the module, which tells whether a newer one has started.
       */
      async fetchData(ctx, settings, run) {
        keep(ctx)
        const before = model.value
        const previous = loadedFor
        const asked = identity()
        await contract.fetchData!(ctx, settings, run)
        if (identity() === asked) loadedFor = asked
        // A new copy of the entity the form already holds, given through v-model, is the parent's edit of it. The
        // draft recorded it as one when the model changed.
        const held = saved.value
        const edited = !!held?.id && !!props.modelValue && previous === loadedFor && model.value.id === held.id && model.value.attributes?.langcode === held.attributes?.langcode
        if (!held || (model.value !== before && !edited)) {
          saved.value = copy(model.value)
          openDraft(ctx)
          // The last save's errors, form error and status were another entity's, or another translation's. The same
          // entity loaded again keeps them.
          if (previous !== undefined && previous !== loadedFor) {
            if (errors.value?.length) errors.value = []
            failure.value = undefined
            response.value = undefined
            status.value = 'idle'
          }
        }
      },

      /**
       * The wrapper component's scoped slots.
       *
       * - DruxtEntity's slots, one per field in the display.
       * - `buttons`, which renders DruxtEntityFormButtons.
       * - `default`, which renders the form error, the fields, the buttons and the status.
       *
       * A form nested in a reference field's `default` renders its fields only.
       *
       * @param ctx - The module context: the language, the client and the model.
       */
      slots: (ctx) => {
        keep(ctx)
        const slots = contract.slots!(ctx)
        const fields = slots.default!
        slots.buttons = (attrs) => h(resolveDynamicComponent('DruxtEntityFormButtons') as Component, {
          ...attrs,
          schema: schema.value || {},
          submitting: submitting.value,
        })
        if (nested) return slots
        slots.default = (attrs) => {
          const children: VNodeChild[] = []
          if (failure.value) {
            children.push(h('div', {
              ...part('alert'),
              role: 'alert',
              tabindex: '-1',
              ref: (el: unknown) => {
                alert = el as HTMLElement | null
              },
            }, failure.value))
          }
          const output = fields(attrs)
          children.push(...(Array.isArray(output) ? output : [output]))
          // No buttons without a form display, because there is nothing to save.
          if (schema.value) children.push(slots.buttons!({}))
          children.push(h('span', { ...part('status', status.value === 'saved' && !submitting.value ? 'saved' : undefined), role: 'status' }, statusText()))
          return children
        }
        return slots
      },

      /**
       * The form's root attributes: `druxt-entity-form` and the entity's anchors. The outer form also gets
       * `aria-busy` while it saves, and the `submit` and `reset` listeners.
       */
      wrapperAttrs: () => {
        const entity = model.value
        const langcode = entity.attributes?.langcode
        return {
          ...classAttr(classes({ element: 'form', type: props.type, mode: props.mode })),
          ...(anchors.enabled ? entityAnchors(entity.type || props.type, entity.id, typeof langcode === 'string' ? langcode : undefined) : {}),
          ...(nested ? {} : { 'novalidate': true, 'aria-busy': submitting.value ? 'true' : undefined, 'onSubmit': onSubmit, 'onReset': onReset }),
        }
      },

      wrapperTag: nested ? 'div' : 'form',

      /** The entity, its schema and the copy a reset restores, sent in the payload. */
      state: { ...contract.state, saved },

      restore(ctx) {
        keep(ctx)
        contract.restore!(ctx)
        loadedFor = identity()
        // The draft opens once mounted. So hydration renders exactly what the server did, and no draft change reaches
        // its render.
        if (instance?.isMounted) openDraft(ctx)
        else restored = ctx
      },
    }

    return useDruxtModule(props, module)
  },
})
