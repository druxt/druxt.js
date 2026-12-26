import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { useNuxtApp, useRouter, useRuntimeConfig } from '#imports'
import { druxtLink, useDruxtSiteLink } from '@druxt/core/runtime'
import { matchAnyPath, settle } from './helpers'

/** The paths Nuxt was asked to prefetch, through its `link:prefetch` hook, while `run` runs. */
const prefetched = async (run: () => Promise<void>): Promise<string[]> => {
  const paths: string[] = []
  const stop = useNuxtApp().hooks.hook('link:prefetch', (path: string) => { paths.push(path) })
  try {
    await run()
  } finally {
    stop()
  }
  return paths
}

describe('druxtLink()', () => {
  // A custom NuxtLink sets up no prefetch of its own: the link asks for it when the visitor points at it or focuses it.
  it('prefetches its page when pointed at or focused, as NuxtLink would, and only once', async () => {
    matchAnyPath()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => druxtLink('/en/recipes', { class: 'link' }, 'Recipes') }), { route: '/' })
    const a = wrapper.find('a.link')
    expect(a.attributes('href')).toBe('/en/recipes')
    expect(await prefetched(async () => {
      await a.trigger('pointerenter')
      await settle()
    })).toEqual(['/en/recipes'])
    expect(await prefetched(async () => {
      await a.trigger('focus')
      await settle()
    })).toEqual([])
  })

  it('prefetches on focus alone', async () => {
    matchAnyPath()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => druxtLink('/en/articles', { class: 'link' }, 'Articles') }), { route: '/' })
    expect(await prefetched(async () => {
      await wrapper.find('a.link').trigger('focus')
      await settle()
    })).toEqual(['/en/articles'])
  })

  // A caller's handlers in `attrs`, such as a wrapper's analytics, run first, then Druxt's own.
  it('runs a click handler the caller gives, then navigates', async () => {
    matchAnyPath()
    const order: string[] = []
    const onClick = vi.fn(() => { order.push('caller') })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => druxtLink('/en/recipes', { class: 'link', onClick }, 'Recipes') }), { route: '/' })
    const stop = useRouter().beforeEach((to) => { order.push(`navigate ${to.path}`) })
    try {
      await wrapper.find('a.link').trigger('click')
      await settle(() => expect(order).toEqual(['caller', 'navigate /en/recipes']))
      expect(onClick).toHaveBeenCalledWith(expect.any(MouseEvent))
    } finally {
      stop()
    }
  })

  // The router follows no click whose default was prevented, as it does for NuxtLink.
  it('does not navigate when the caller\'s click handler prevents the default', async () => {
    matchAnyPath()
    const visited: string[] = []
    const onClick = vi.fn((event: MouseEvent) => event.preventDefault())
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => druxtLink('/en/articles', { class: 'link', onClick }, 'Articles') }), { route: '/' })
    const stop = useRouter().beforeEach((to) => { visited.push(to.path) })
    try {
      await wrapper.find('a.link').trigger('click')
      await settle()
      expect(onClick).toHaveBeenCalled()
      expect(visited).toEqual([])
    } finally {
      stop()
    }
  })

  // A target other than this window is the browser's to follow: a parent frame, the top window or a named one. The
  // router would change this frame's route in its place.
  it.each(['_parent', '_TOP', 'preview'])('leaves a link with the target %s to the browser', async (target) => {
    matchAnyPath()
    const visited: string[] = []
    let prevented: boolean | undefined
    // The parent sees the click after the link has, and stops the test page from following it.
    const onClick = (event: MouseEvent) => {
      prevented = event.defaultPrevented
      event.preventDefault()
    }
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', { onClick }, [druxtLink('/en/articles', { class: 'link', target }, 'Articles')]) }), { route: '/' })
    const stop = useRouter().beforeEach((to) => { visited.push(to.path) })
    try {
      await wrapper.find('a.link').trigger('click')
      await settle()
      expect(visited).toEqual([])
      expect(prevented).toBe(false)
    } finally {
      stop()
    }
  })

  it.each(['pointerenter', 'focus'])('runs a %s handler the caller gives, then prefetches', async (event) => {
    matchAnyPath()
    const order: string[] = []
    const handler = vi.fn(() => { order.push('caller') })
    const name = event === 'focus' ? 'onFocus' : 'onPointerenter'
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => druxtLink('/en/tags', { class: 'link', [name]: handler }, 'Tags') }), { route: '/' })
    const stop = useNuxtApp().hooks.hook('link:prefetch', () => { order.push('prefetch') })
    try {
      await wrapper.find('a.link').trigger(event)
      await settle(() => expect(order).toEqual(['caller', 'prefetch']))
      expect(handler).toHaveBeenCalledTimes(1)
    } finally {
      stop()
    }
  })

  it('runs every handler of a list the caller gives', async () => {
    matchAnyPath()
    const first = vi.fn()
    const second = vi.fn()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => druxtLink('/en/list', { class: 'link', onFocus: [first, second] }, 'List') }), { route: '/' })
    expect(await prefetched(async () => {
      await wrapper.find('a.link').trigger('focus')
      await settle()
    })).toEqual(['/en/list'])
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('useDruxtSiteLink()', () => {
  // The site's own host is the one `druxt.siteUrl` names, as for the router's canonical link.
  it('takes a URL on the host of druxt.siteUrl as a page of the site, and one on another host as a link like any other', async () => {
    const druxt = useRuntimeConfig().public.druxt as Record<string, unknown>
    const before = druxt.siteUrl
    druxt.siteUrl = 'https://www.site.test'
    try {
      let siteLink: ReturnType<typeof useDruxtSiteLink> = () => undefined
      await mountSuspended(defineComponent({
        setup: () => {
          siteLink = useDruxtSiteLink()
          return () => h('div')
        },
      }), { route: '/' })
      expect(siteLink('https://www.site.test/about?tab=1#top')).toEqual({ to: '/about?tab=1#top' })
      expect(siteLink('https://elsewhere.test/about')).toBeUndefined()
    } finally {
      druxt.siteUrl = before
    }
  })

  // Drupal is served under a path, and its address is left out of the pages. A page is then given the path alone.
  it('tells a file under Drupal\'s base path when Drupal\'s address is hidden', async () => {
    const druxt = useRuntimeConfig().public.druxt as Record<string, unknown>
    const before = { baseUrl: druxt.baseUrl, baseUrlHidden: druxt.baseUrlHidden, proxy: druxt.proxy }
    Object.assign(druxt, { baseUrl: '/drupal', baseUrlHidden: true, proxy: { api: true, files: true } })
    try {
      let siteLink: ReturnType<typeof useDruxtSiteLink> = () => undefined
      await mountSuspended(defineComponent({
        setup: () => {
          siteLink = useDruxtSiteLink()
          return () => h('div')
        },
      }), { route: '/' })
      for (const url of ['/drupal/sites/default/files/guide.pdf', 'http://localhost:3000/drupal/sites/default/files/guide.pdf']) {
        // An `href`, which the browser follows, and no `to`, which the router would.
        expect(siteLink(url), url).toEqual({ href: expect.stringMatching(/\/sites\/default\/files\/guide\.pdf$/) })
      }
    } finally {
      Object.assign(druxt, before)
      if (before.baseUrlHidden === undefined) delete druxt.baseUrlHidden
    }
  })
})
