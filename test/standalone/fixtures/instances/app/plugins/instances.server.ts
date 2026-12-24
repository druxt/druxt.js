import { getCurrentInstance } from 'vue'

// Each server render's component instances, by name and their parent's name, for test/standalone/instances.test.ts.
const renders = ((globalThis as Record<string, unknown>).__druxtInstances ||= new Map<string, Array<[string, string]>>()) as Map<string, Array<[string, string]>>

const nameOf = (type: unknown): string => {
  const { name, __name } = (type || {}) as { name?: string, __name?: string }
  return name || __name || 'Anonymous'
}

export default defineNuxtPlugin((nuxtApp) => {
  const seen: Array<[string, string]> = []
  renders.set(nuxtApp.ssrContext!.url, seen)
  nuxtApp.vueApp.mixin({
    beforeCreate() {
      const instance = getCurrentInstance()
      if (instance) seen.push([nameOf(instance.type), nameOf(instance.parent?.type)])
    },
  })
})
