/**
 * Emits `input` once for each change of a module component's model.
 *
 * `DruxtModule` and the wrapper emit some changes themselves. This listens to
 * the component's own `input`, and emits the changes nothing else did.
 *
 * It sits beside the components because they are copied into `dist/` as they
 * are, and it is an `.mjs` file so that Nuxt does not register it as one.
 *
 * @private
 */
export const emitOnce = {
  created() {
    this.heardInput = this.value
    this.$on('input', (value) => {
      this.heardInput = value
    })
  },

  watch: {
    // Runs after DruxtModule's own model watcher.
    model() {
      if (this.model !== this.heardInput) this.$emit('input', this.model)
    },
  },
}
