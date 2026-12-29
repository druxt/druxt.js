import { inject, ref } from 'vue'
import type { InjectionKey, Ref } from 'vue'
import type { JsonApiError, JsonApiResource } from '@druxt/client'
import type { DruxtEntityModel } from './types'

/**
 * Where a form's save stands: `idle`, `saved`, `staged`, `reset` or `error`.
 *
 * `staged` means the destination took the change elsewhere. `error` follows a failed save. Whether a save is running
 * is in `submitting`, not here.
 */
export type DruxtEntityFormStatus = 'idle' | 'saved' | 'staged' | 'reset' | 'error'

/** What DruxtEntityForm provides to the components inside it, and `useDruxtEntityForm()` returns. */
export interface DruxtEntityFormContext {
  /**
   * Saves the entity: a POST for a new entity, a PATCH for one with an id.
   *
   * It resolves to the saved resource, to `false` when a save is already running, or to `undefined` when the save
   * failed.
   */
  submit: () => Promise<JsonApiResource | false | undefined>
  /** Restores the entity as it was loaded or last saved, and clears the errors. */
  reset: () => void
  /** Whether a save is running. */
  submitting: Ref<boolean>
  /** The JSON:API errors of the last save. Empty after a successful save or a reset. The form's `v-model:errors`. */
  errors: Ref<JsonApiError[] | undefined>
  /** The last save's response document. Undefined before a save, after a reset, or when no response came back. */
  response: Ref<unknown>
  /** The entity, as the form renders it. Setting it sets the form's v-model. */
  model: Ref<DruxtEntityModel | undefined>
  /** Where the form's save stands. */
  status: Ref<DruxtEntityFormStatus>
  /**
   * Adds a step the form runs before it saves, such as a picker creating the terms it offered.
   *
   * A step resolves to the errors it met, each naming its field. Any error stops the save.
   *
   * It is called with `stopped()`, which tells whether a sign-in or a sign-out closed the form's draft since the steps
   * began. Nothing is saved then, so a step that writes to Drupal writes no more.
   *
   * Its second argument, `apply()`, runs a change the step makes to the entity, such as the id of a term it created.
   * Made through it, the change doesn't open a draft that was closed meanwhile. What a person types then does.
   *
   * It returns a function that removes the step.
   */
  beforeSave?: (step: (stopped: () => boolean, apply: (change: () => void) => void) => Promise<JsonApiError[]>) => () => void
  /** The entity as it was loaded or last saved. A widget's choices follow it, for example. */
  saved?: Ref<DruxtEntityModel | undefined>
}

/**
 * The injection key DruxtEntityForm provides its context under.
 *
 * It is made with `Symbol.for`, so a second copy of the module finds the same key.
 */
export const DRUXT_ENTITY_FORM: InjectionKey<DruxtEntityFormContext> = Symbol.for('druxt.entity.form')

/**
 * Gets the nearest DruxtEntityForm's context: its save and reset, its state and its entity.
 *
 * It is for a wrapper or a component inside the form, such as DruxtEntityFormButtons. Outside a form, the actions do
 * nothing and the refs are empty.
 *
 * @returns The form's context.
 *
 * @example <caption>A DruxtEntityFormButtons wrapper with one Save button</caption> @lang vue
 * <script setup lang="ts">
 * const { submit, submitting } = useDruxtEntityForm()
 * </script>
 *
 * <template>
 *   <button type="button" :disabled="submitting" @click="submit()">Save</button>
 * </template>
 */
export const useDruxtEntityForm = (): DruxtEntityFormContext => inject(DRUXT_ENTITY_FORM, undefined) ?? {
  submit: () => Promise.resolve(false),
  reset: () => {},
  submitting: ref(false),
  errors: ref([]),
  response: ref(),
  model: ref(),
  status: ref('idle'),
}
