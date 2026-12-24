import { watch } from 'vue'
import { defineNuxtPlugin, useRoute } from '#app'
import { useDruxtDevtools } from '@druxt/core/runtime'
import { routeBlocks } from '../utils/devtools-route'
import { useDruxtRouterStore } from '../store'

/** Adds the router's Route section to the development tools. Core registers this plugin in development only. */
export default defineNuxtPlugin({
  name: 'druxt-router-devtools',
  dependsOn: ['druxt-router'],
  setup() {
    const route = useRoute()
    const store = useDruxtRouterStore()
    const section = useDruxtDevtools().section({ id: 'route', label: 'Route' }, () => routeBlocks(route.path, store.route, route.meta.langcode as string | undefined))
    watch(() => [route.path, route.meta.langcode, store.route], () => section.refresh(), { deep: true })
  },
})
