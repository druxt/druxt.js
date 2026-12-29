import { h, resolveDynamicComponent } from 'vue'
import type { Component, VNodeChild } from 'vue'
import { useDruxtDevtools } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'

/** The code development logs for an `editing` prop. In-place editing comes in a later release. */
export const DRUXT_E_EDITING_PENDING = 'DRUXT_E04008'

/** The name of the component that `editing` renders. An editing module renders its controls in it. */
export const DRUXT_EDIT_CONTROLS = 'DruxtEditControls'

/** What DruxtEditControls is given: the entity, and also the field when the controls are a field's. */
export interface DruxtEditControlsTarget {
  type: string
  id?: string
  langcode?: string
  field?: string
  delta?: number
}

// The modules already warned about. Each is warned about once for each process.
const warned = new Set<string>()

/**
 * Adds edit controls to a module's contract.
 *
 * While `editing` is on:
 *
 * - The module's output starts with DruxtEditControls.
 * - The wrapper gets an `editControls` slot, so it can place the controls itself.
 *
 * The in-place widgets come in 2.1.0. Until then the output is otherwise the same, and development notes it with
 * `DRUXT_E04008`.
 *
 * @param contract - The module's contract.
 * @param options - Whether editing is on, the controls' target, and the module's name for the note.
 * @returns The contract.
 */
export function withEditControls<T extends DruxtModuleContract>(contract: T, { editing, target, module }: { editing: () => boolean, target: () => DruxtEditControlsTarget | undefined, module: string }): T {
  const devtools = useDruxtDevtools()
  const slots = contract.slots
  if (!slots) return contract
  const note = (ctx: DruxtModuleContext) => {
    if (!import.meta.dev) return
    const title = `${module} renders its view with editing set: in-place editing comes in 2.1.0.`
    const detail = 'Until then, editing renders DruxtEditControls before the output, for an editing module\'s controls, and the output is otherwise the same. Edit the entity with DruxtEntityForm, which shares its draft with every editor through useDruxtEditStore().'
    devtools.note(ctx, { kind: 'editing-pending', title, detail })
    if (!warned.has(module)) {
      warned.add(module)
      console.warn(`[druxt] ${DRUXT_E_EDITING_PENDING}: ${title} ${detail}`)
    }
  }
  return {
    ...contract,
    /**
     * The module's slots, with the edit controls while `editing` is on.
     *
     * `default` starts with the controls. `editControls` renders them alone, for a wrapper that places them itself.
     *
     * @param ctx - The module context: the language, the client and the model.
     *
     * @example <caption>A wrapper with the controls after the fields</caption> @lang vue
     * <template>
     *   <article>
     *     <slot name="body" />
     *     <slot name="editControls" />
     *   </article>
     * </template>
     */
    slots: (ctx: DruxtModuleContext) => {
      const built = slots(ctx)
      const to = target()
      if (!editing() || !to) return built
      note(ctx)
      const controls = (): VNodeChild => h(resolveDynamicComponent(DRUXT_EDIT_CONTROLS) as Component, { ...to })
      const inner = built.default
      built.editControls = controls
      built.default = (attrs) => {
        const output = inner ? inner(attrs) : []
        return [controls(), ...(Array.isArray(output) ? output : [output])]
      }
      return built
    },
  }
}
