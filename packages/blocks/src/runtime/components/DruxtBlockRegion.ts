import { computed, defineComponent, h, ref, shallowRef, watch } from 'vue'
import { useNuxtApp, useRoute } from '#imports'
import { druxtModuleEmits, druxtModuleProps, useDruxtDevtools, useDruxtLanguages, useDruxtModule, useDruxtPageLangcode } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'
import { getDruxtStores } from '@druxt/core/registry'
import { isMapKey } from '@druxt/core/routes'
import { useDruxtSettings } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtSlot, DruxtSlots } from '@druxt/core/types'
import { useDruxtBlocksDevtools } from '../devtools'
import type { DruxtBlockDecision } from '../devtools'
import { DRUXT_E08003 } from '../errors'
import { useDruxtPlacements } from '../placements'
import type { DruxtBlockPlacement, DruxtBlocksSettings, DruxtBlockUnknownVisibility, DruxtBlockVisibilityContext } from '../types'
import { isVisible, pagePath } from '../visibility/visibility'
import DruxtBlock from './DruxtBlock'

/** The parts of the router store's route that the visibility check reads. */
interface RouteForVisibility {
  /** Whether the page is the front page. */
  isHomePath?: boolean
  /** The route's entity. */
  entity?: { type?: string, bundle?: string, id?: string, uuid?: string, langcode?: string }
  /** The route's view. */
  view?: { langcode?: string }
}

/**
 * The DruxtBlockRegion component renders the blocks a Drupal theme places in a region.
 *
 * It reads the theme's placements once for each language, for every region and block of the page:
 *
 * - On the server, they come from the placements the process holds. The process reads Drupal with the build's
 *   credentials, and holds what it read until `/api/_druxt/cache/clear`.
 * - In the browser, they come from the site's `/api/_druxt/blocks/<theme>/<lang>` route.
 * - A hydrated page makes no request.
 *
 * It keeps the region's enabled placements that show on the page, sorted by weight. It passes each `DruxtBlock` its
 * placement, so a block costs no request of its own.
 *
 * Visibility is checked as Drupal checks it, for `request_path`, `language`, `entity_bundle:<type>` and `node_type`.
 * A condition the frontend cannot check, such as `user_role`, hides the block from every visitor. It also adds a
 * `DRUXT_E08003` note in the development tools. With `druxt.blocks.visibility.unknown` set to `show`, the block
 * shows to every visitor instead.
 *
 * Without a wrapper of the site's own, it renders each visible block in place, with no element of its own. A region
 * with no visible block renders nothing.
 *
 * @slot default { blocks, name, theme } - Every visible block, or the template used in place of a wrapper component.
 * @slot [drupal_internal__id] - One visible block, by its placement's machine name, such as `umami_branding`.
 *
 * @see https://druxtjs.org/modules/blocks
 *
 * @example @lang vue
 * <DruxtBlockRegion name="header" theme="umami" />
 *
 * @example <caption>A layout of Umami's regions</caption> @lang vue
 * <DruxtBlockRegion v-for="name in ['header', 'content', 'footer']" :key="name" :name="name" theme="umami" />
 *
 * @example <caption>DruxtBlockRegion wrapper component boilerplate, DruxtBlockRegionHeader.vue</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockRegionProps)
 * const { blocks } = useDruxtBlockRegion(props)
 * </script>
 *
 * <template>
 *   <header v-if="blocks.length">
 *     <slot name="umami_branding" />
 *     <slot name="umami_main_menu" />
 *   </header>
 * </template>
 */
export default defineComponent({
  name: 'DruxtBlockRegion',

  props: {
    ...druxtModuleProps,
    /**
     * The region's machine name, from the theme's block layout (/admin/structure/block), such as `header`.
     *
     * @example @lang vue
     * <DruxtBlockRegion name="footer" theme="umami" />
     */
    name: { type: String, default: 'content' },
    /**
     * The machine name of the Drupal theme whose block layout the region is in, such as `umami`.
     *
     * @example @lang vue
     * <DruxtBlockRegion name="header" theme="olivero" />
     */
    theme: { type: String, required: true },
  },

  // The list is spread, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup(props) {
    // These are read in `setup()`. A hook awaits, and after an await it is outside the Nuxt context, where a
    // composable throws.
    const nuxtApp = useNuxtApp()
    const route = useRoute()
    const placements = useDruxtPlacements()
    const druxtSettings = useDruxtSettings()
    const devtools = useDruxtDevtools()
    const { defaultLangcode } = useDruxtLanguages()

    // The language, as the module reads it: the `langcode` prop, or the route's langcode without one.
    const lang = useDruxtPageLangcode(() => props.langcode)

    // The router's store, when @druxt/router is installed. It tells whether this is the front page, and it has the
    // route's entity. Blocks never depend on the router.
    const useRouterStore = getDruxtStores().druxtRouter
    const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: RouteForVisibility } : undefined

    /**
     * The machine names of the region's visible placements, in weight order.
     *
     * They refer to the placements the page holds.
     */
    const blocks = ref<string[]>([])

    /** The key the placements are held under. It names the theme and the language they were read for. */
    const read = ref<string | undefined>()

    /**
     * The visible placements themselves. It is set on a prerender only.
     *
     * A generated site's client navigation loads a page's data, and no state. So the region renders these when the
     * page holds no placements.
     */
    const copy = ref<DruxtBlockPlacement[] | undefined>()

    /** The theme's placements, as they were read for this region. */
    const held = computed<DruxtBlockPlacement[]>(() => (read.value ? placements.state.value[read.value] : undefined) || [])

    /** The placements the region last showed. It keeps showing them while a flush's read is out. */
    const last = shallowRef<DruxtBlockPlacement[]>([])

    /**
     * The region's visible placements. The copy is used only when the page holds no placements for the region. With
     * neither, as after a flush, the region shows what it last showed until its placements are read again.
     */
    const visible = computed<DruxtBlockPlacement[]>(() => {
      const present = !!read.value && !!placements.state.value[read.value]
      if (copy.value && read.value && !present) return copy.value
      if (read.value && !present) return last.value
      return blocks.value
        .map((id) => held.value.find((block) => block.attributes.drupal_internal__id === id))
        .filter((block): block is DruxtBlockPlacement => !!block)
    })

    // The module's context, kept from the hooks. A read after a flush goes through it.
    let module: DruxtModuleContext | undefined
    // A cache clear, such as the one a sign-in or a sign-out makes, means the placements a region on the page was
    // read from are the last visitor's. The region then reads them again: 1.x read them again too. The placements
    // themselves are emptied at the next read, so the store's own flush is the signal. This runs in the browser.
    if (import.meta.client) {
      watch(visible, (shown) => {
        if (read.value && placements.state.value[read.value]) last.value = shown
      }, { immediate: true })
      const store = useDruxtStore()
      watch(() => store.resources, () => {
        if (module && !copy.value) void module.refresh()
      })
    }

    /** What happens to a block with a condition the frontend cannot check: `hide`, unless the setting is `show`. */
    const unknown = (): DruxtBlockUnknownVisibility => ((druxtSettings.blocks as Partial<DruxtBlocksSettings> | undefined)?.visibility?.unknown === 'show' ? 'show' : 'hide')

    /** Gets the page, as the visibility conditions see it. */
    const page = (language: string | undefined): DruxtBlockVisibilityContext => {
      const stored = routerStore?.route || {}
      // The prefix the site serves the route's language at, or else the region's, comes off a path that starts with it,
      // as in 1.x. It is not always the langcode. A page of the site's own can name a language and have no prefix, such
      // as `/contact`, whose first segment is then part of the path.
      const served = (route.meta.langcode as string | undefined) || language
      const prefix = served ? nuxtApp.$druxt.urlPrefix(served) : undefined
      const path = pagePath(route.path, prefix)
      const entity = stored.entity
      return {
        path,
        front: stored.isHomePath ?? path === '/',
        systemPath: entity?.type && entity.id ? `/${entity.type}/${entity.id}` : undefined,
        // A page without a prefix is in the default language, whatever its entity's language is. The entity's
        // langcode is used only when the site's languages are unknown.
        lang: language || defaultLangcode.value || entity?.langcode || stored.view?.langcode,
        entity: entity?.type ? { type: entity.type, bundle: entity.bundle } : undefined,
      }
    }

    /** Gets each enabled placement of the region, in weight order, with whether it shows on the page. */
    const decide = (all: DruxtBlockPlacement[], language: string | undefined): DruxtBlockDecision[] => {
      const context = page(language)
      return all
        .filter((block) => block.attributes.region === props.name && block.attributes.status !== false)
        .sort((a, b) => a.attributes.weight - b.attributes.weight)
        .map((block) => ({ block, visibility: isVisible(block, context, unknown()) }))
    }

    // The keys of the notes on the instance, in development. There is one note for each placement that has a
    // condition the frontend cannot check.
    let noted: string[] = []

    // Adds a note for each such placement, and removes the notes that no longer apply.
    const note = (ctx: DruxtModuleContext, decisions: DruxtBlockDecision[]) => {
      if (!import.meta.dev) return
      const keys: string[] = []
      for (const { block, visibility } of decisions) {
        if (!visibility.unchecked) continue
        const id = block.attributes.drupal_internal__id
        const key = `${DRUXT_E08003}:${id}`
        keys.push(key)
        devtools.note(ctx, {
          kind: DRUXT_E08003,
          key,
          title: `${id} has a visibility condition the frontend cannot check, ${visibility.unchecked.join(', ')}, so it is ${visibility.visible ? 'shown' : 'hidden'}.`,
        })
      }
      for (const key of noted.filter((key) => !keys.includes(key))) devtools.removeNote(ctx, key)
      noted = keys
    }

    useDruxtBlocksDevtools(() => ({ region: props.name, decisions: decide(held.value, lang.value) }))

    /**
     * The region's module contract.
     *
     * It has the wrapper candidates, the read of the placements and the visibility check, a slot for each visible
     * block, and what the payload holds. The core module runs it, as it ran 1.x's `druxt` option.
     */
    const contract: DruxtModuleContract = {
      /** Gets the wrapper candidates: the region and theme, then `Default`. */
      componentOptions: () => [[props.name, props.theme], ['default']],

      /** Reads the theme's placements, which are held for the page, and keeps the region's visible ones. */
      async fetchData(ctx) {
        module = ctx
        if (!props.theme) return

        const language = ctx.lang.value
        const all = await placements.get(props.theme, language)
        const decisions = decide(all, language)
        read.value = placements.keyFor(props.theme, language)

        const shown = decisions.filter(({ visibility }) => visibility.visible).map(({ block }) => block)
        blocks.value = shown.map((block) => block.attributes.drupal_internal__id)
        copy.value = import.meta.prerender ? shown : undefined
        note(ctx, decisions)
      },

      /**
       * Gets what the wrapper receives, beside the language and the model.
       *
       * @example @lang js
       * { blocks: [{ type: 'block--block', id: '566890e9-6b25-480f-a88d-d9c69452969a', attributes: { drupal_internal__id: 'umami_branding' } }], name: 'header', theme: 'umami' }
       */
      propsData: () => ({ blocks: visible.value, name: props.name, theme: props.theme }),

      /**
       * Gets the slots.
       *
       * There is one slot for each visible block, named by the block's machine name. The default slot renders every
       * visible block in place. A block named `__proto__`, `hasOwnProperty` or a key Vue keeps for itself, such as
       * `__v_raw`, has no slot of its own, because a map of slots can hold none under such a name.
       *
       * A block takes the attributes its slot is rendered with, such as `<slot name="umami_branding" class="top" />`.
       * It has a ref on the region, named for the placement, as in 1.x.
       *
       * @param ctx - The module context, whose language each block renders in.
       *
       * @example <caption>Two blocks of the header, by name, in a wrapper</caption> @lang vue
       * <template>
       *   <header>
       *     <slot name="umami_branding" />
       *     <slot name="umami_main_menu" />
       *   </header>
       * </template>
       */
      slots: (ctx) => {
        const slots: DruxtSlots = {}
        // A block takes the attributes its slot is rendered with, and has a ref on the region named for it, as in 1.x.
        // A block named as a key a map can't hold, such as `__proto__`, gets no ref.
        const render = (block: DruxtBlockPlacement): DruxtSlot => (attrs) => {
          const id = block.attributes.drupal_internal__id
          return h(DruxtBlock, { ...attrs, key: block.id, ...(isMapKey(id) ? { ref: id } : {}), block, langcode: ctx.lang.value })
        }
        for (const block of visible.value) {
          // A block's machine name is Drupal's own. A map can hold no slot under one such as `__proto__`, so such a
          // block renders in the default slot alone.
          if (isMapKey(block.attributes.drupal_internal__id)) slots[block.attributes.drupal_internal__id] = render(block)
        }
        slots.default = (attrs) => visible.value.map((block) => (isMapKey(block.attributes.drupal_internal__id) ? slots[block.attributes.drupal_internal__id]! : render(block))(attrs))
        return slots
      },

      /** Tells whether the region has no visible block. Such a region renders nothing, whatever the site set on it. */
      empty: () => !visible.value.length,

      /** What a wrapper created by the development template tool starts with. */
      template: {
        debug: 'blocks',
        from: '@druxt/blocks/runtime',
        props: 'druxtBlockRegionProps',
        composable: { name: 'useDruxtBlockRegion', use: ['blocks'] },
      },

      /**
       * What the payload holds: the machine names of the visible placements, and where the placements are held.
       *
       * The placements themselves are sent once, in state. A prerender sends the visible placements too, because a
       * generated site's page payload carries no state.
       */
      // A server render that is not a prerender sends no copy, not even an empty key. The browser reads a copy when
      // one is sent.
      state: import.meta.server && !import.meta.prerender ? { blocks, read } : { blocks, read, copy },

      /**
       * Restores the payload. In development, it notes the hydrated decisions.
       *
       * When the page does not hold the placements, the region renders the prerender's copy. With no copy, as with
       * the shared entry of another prerendered page, that is a miss, and the theme's placements are read again.
       */
      restore(ctx) {
        module = ctx
        if (read.value && !placements.state.value[read.value]) return !!copy.value
        if (import.meta.dev && props.theme) note(ctx, decide(held.value, ctx.lang.value))
      },

      /**
       * Every input the blocks depend on: the region, the theme, the page, and the router store's route.
       *
       * The route may resolve after the region first decides. Core adds the language.
       */
      watch: () => [props.name, props.theme, route.path, routerStore?.route?.entity?.uuid, routerStore?.route?.isHomePath],
    }

    return useDruxtModule(props, contract)
  },
})
