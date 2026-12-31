import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { useNuxtApp, useState } from '#imports'
import DruxtMenu from '../../packages/menu/src/runtime/components/DruxtMenu'
import { DRUXT_MENU_SOURCE_STATE } from '../../packages/menu/src/runtime/plugins/menu'
import { settle } from './helpers'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'

// The build's flags as a site without @druxt/devtools gets them.
vi.mock('#build/druxt/devtools.mjs', () => ({ nuxtDevtools: false, vueDevtools: false, druxtDevtools: false }))

describe('useDruxtDevtools() without @druxt/devtools installed', () => {
  it('does nothing: no section, event or action reaches the tools', async () => {
    // Through the package, as the modules use it: a source import would be a second registry.
    const { useDruxtDevtools } = await import('@druxt/core/devel')
    const devtools = useDruxtDevtools()
    const provider = vi.fn(() => [])
    const handler = vi.fn()
    const section = devtools.section({ id: 'absent', label: 'Absent' }, provider)
    section.refresh()
    devtools.event('absent event')
    devtools.action({ id: 'absent:run', label: 'Run' }, handler)()
    expect(provider).not.toHaveBeenCalled()
    const channel = (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel } | undefined)?.channel
    expect(channel?.snapshot().sections.map((item) => item.id) ?? []).not.toContain('absent')
    expect(channel?.snapshot().timeline.map((item) => item.label) ?? []).not.toContain('absent event')
  })

  it('adds no Menus section for a menu', async () => {
    useState(DRUXT_MENU_SOURCE_STATE).value = 'linkset'
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(DruxtMenu, { name: 'main' })]) }))
    await settle()
    expect(wrapper.findComponent({ name: 'DruxtMenu' }).exists()).toBe(true)
    const channel = (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel } | undefined)?.channel
    expect(channel?.snapshot().sections.map((item) => item.id) ?? []).not.toContain('menus')
  })
})
