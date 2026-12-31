import { computed, defineComponent, getCurrentInstance, provide, ref, shallowRef, watch } from 'vue'
import type { PropType } from 'vue'
import { createError, useNuxtApp } from '#imports'
import { getDruxtStores } from '@druxt/core/registry'
import { entityAnchors } from '@druxt/core/anchors'
import { druxtModuleEmits, druxtModuleProps, useDruxtAnchors, useDruxtClasses, useDruxtDevtools, useDruxtModule, useDruxtPageTitle } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'
import { useDruxtSettings } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtComponentOptionSets } from '@druxt/core/types'
import { DRUXT_BLOCK } from '../composables'
import { DRUXT_E08002, DRUXT_E08003, DRUXT_E08004, DRUXT_E08005 } from '../errors'
import { useDruxtPlacements } from '../placements'
import type { DruxtBlockPlacement, DruxtBlocksSettings } from '../types'
import { isVisible } from '../visibility/visibility'
import type { DruxtBlockHandoff } from '../visibility/plugin'
import { blockContentTarget, DRUXT_BLOCK_HANDOFFS, DRUXT_SILENT_BLOCK_PLUGINS, pluginParts } from '../visibility/plugin'
import { brandingParts } from '../utils/branding'
import type { DruxtSiteSettings } from '../utils/branding'
import { useLanguageSwitcher } from '../utils/switcher'

/**
 * The part of @druxt/menu's store that a menu block reads.
 *
 * It is typed here, because blocks never imports the menu module.
 */
interface MenuStore {
  get: (context: { name: string, prefix?: string, source?: string, query?: Record<string, unknown> }, client?: unknown) => Promise<Array<{ id: string, parent?: string }> | undefined>
}

/**
 * The DruxtBlock component renders a Drupal block placement.
 *
 * The placement is one a region passes to it, or one named by its machine name or its uuid.
 *
 * - With `block`, as `DruxtBlockRegion` passes it, the component makes no request.
 * - With `id` or `uuid`, it finds the placement in a theme the page already holds. Otherwise it asks the server for
 *   that one placement, once for each page and language. A placement with a condition the frontend cannot check,
 *   such as `user_role`, is then not rendered, unless `druxt.blocks.visibility.unknown` is `show`.
 *
 * It resolves a wrapper by the block's plugin, region and theme, as 1.x did, and passes the placement to it.
 *
 * Its root element has the classes `druxt-block` and `druxt-block--<plugin>`. In development it also has the
 * placement's anchors.
 *
 * A block with no wrapper renders nothing. The development tools list it, with the wrappers it looked for.
 *
 * @slot default { block } - The template used in place of a wrapper component.
 *
 * @see https://druxtjs.org/modules/blocks
 *
 * @example <caption>Render a block by its placement's machine name</caption> @lang vue
 * <DruxtBlock id="umami_branding" />
 *
 * @example <caption>Render a block by its placement's uuid</caption> @lang vue
 * <DruxtBlock uuid="59104acd-88e1-43c3-bd5f-35800f206394" />
 *
 * @example <caption>Render a placement a region hands it, with no read</caption> @lang vue
 * <DruxtBlock v-for="block in blocks" :key="block.id" :block="block" />
 *
 * @example <caption>DruxtBlock wrapper component boilerplate, DruxtBlockSystemBrandingBlock.vue</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockProps)
 * const { label, labelVisible } = useDruxtBlock(props)
 * </script>
 *
 * <template>
 *   <NuxtLink to="/">{{ label }}</NuxtLink>
 * </template>
 */
export default defineComponent({
  name: 'DruxtBlock',

  /** The placement to render is given by one of `id`, `uuid` or `block`. Core's module props are here too. */
  props: {
    ...druxtModuleProps,
    /**
     * The placement's machine name, from Drupal's block layout (/admin/structure/block), such as `umami_branding`.
     *
     * @example @lang vue
     * <DruxtBlock id="umami_branding" />
     */
    id: { type: String, default: undefined },
    /**
     * The placement's uuid. It is used before `id` when both are set.
     *
     * @example @lang vue
     * <DruxtBlock uuid="59104acd-88e1-43c3-bd5f-35800f206394" />
     */
    uuid: { type: String, default: undefined },
    /**
     * The placement itself, as `DruxtBlockRegion` passes it. It needs no request.
     *
     * It is used before `uuid` and `id`.
     */
    block: { type: Object as PropType<DruxtBlockPlacement>, default: undefined },
  },

  // The list is spread, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup(props) {
    // These are read in `setup()`. A hook awaits, and after an await it is outside the Nuxt context, where a
    // composable throws.
    const placements = useDruxtPlacements()
    const classes = useDruxtClasses()
    const anchors = useDruxtAnchors()

    // The page title block's claim. It is made from this setup scope, so it is released when the block unmounts.
    const pageTitle = useDruxtPageTitle()
    const devtools = useDruxtDevtools()

    // The languages the switcher links, which tell whether its block has anything to show.
    const switcher = useLanguageSwitcher()

    // The settings have the site's name, slogan and logo. They decide whether the bundled branding has anything to
    // show.
    const settings = useDruxtSettings()
    const instance = getCurrentInstance()!

    // The router's store, when @druxt/router is installed. It has the label for the page title. Blocks never depend
    // on the router.
    const nuxtApp = useNuxtApp()
    const useRouterStore = getDruxtStores().druxtRouter
    const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: { label?: string } } : undefined
    const routeLabel = (): string | undefined => routerStore?.route?.label

    /** Whether a component is registered where this block resolves its wrappers. */
    const registered = (name: string): boolean =>
      !!((instance.type as { components?: Record<string, unknown> }).components?.[name] || instance.appContext.components[name])

    /** The name of the bundled silent wrapper for a plugin, such as `DruxtBlockSystemMessagesBlock`. */
    const silentWrapper = (plugin: string): string => `DruxtBlock${plugin.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')}`

    /**
     * Whether the block resolved the bundled default of a name.
     *
     * It did when the component registered under the name is the bundled one, which declares `druxtBlockDefault`. A
     * component that a site registers under the same name is the site's.
     */
    const isBundled = (ctx: DruxtModuleContext, name: string): boolean => ctx.wrapper.value === name
      && (ctx.wrapperComponent.value as { druxtBlockDefault?: boolean } | undefined)?.druxtBlockDefault === true

    /**
     * Notes, in development, that a bundled wrapper hands off to a module the site does not install.
     *
     * Without a handoff, it removes the note.
     */
    const noteHandoff = (ctx: DruxtModuleContext, handoff?: DruxtBlockHandoff) => {
      if (!import.meta.dev) return
      if (!handoff) return devtools.removeNote(ctx, DRUXT_E08004)
      devtools.note(ctx, { kind: DRUXT_E08004, title: `The block hands off to ${handoff.component}, which needs ${handoff.module}: add it to your modules. It renders nothing meanwhile.` })
    }

    /**
     * Tells whether a placement the block read itself is left out, for a condition the frontend cannot check.
     *
     * Such a placement went through no region's check, and every visitor reads the same one. With a condition such as
     * `user_role` it is not rendered, unless `druxt.blocks.visibility.unknown` is `show`. Development notes it as
     * `DRUXT_E08003`. A placement that is given was checked by whoever gave it.
     */
    const unchecked = (ctx: DruxtModuleContext, block: DruxtBlockPlacement): boolean => {
      const conditions = props.block ? undefined : isVisible(block, { path: '/', front: false }, 'hide').unchecked
      const shown = (settings.blocks as Partial<DruxtBlocksSettings> | undefined)?.visibility?.unknown === 'show'
      if (import.meta.dev) {
        if (!conditions) devtools.removeNote(ctx, DRUXT_E08003)
        else devtools.note(ctx, { kind: DRUXT_E08003, title: `${block.attributes.drupal_internal__id} has a visibility condition the frontend cannot check, ${conditions.join(', ')}, so it is ${shown ? 'shown' : 'hidden'}.` })
      }
      return !!conditions && !shown
    }

    /**
     * Notes, in development, a Views block's own page size. Without a size, it removes the note.
     *
     * The size is read from the block's settings, and kept on the instance until the view can send it. The view
     * cannot send it yet, because Drupal answers a size outside the display's exposed options with no rows.
     */
    const notePageSize = (ctx: DruxtModuleContext, size?: number) => {
      if (!import.meta.dev) return
      if (!size) return devtools.removeNote(ctx, DRUXT_E08005)
      devtools.note(ctx, { kind: DRUXT_E08005, title: `The block's items_per_page, ${size}, is not applied yet: the view shows its own page size.` })
    }

    /**
     * Where a placement that was read by id or uuid is held.
     *
     * It is JSON, with the key the placement is held under in the page's placements, and the placement's uuid.
     */
    const read = ref<string | undefined>()

    /**
     * Whether a menu block's menu has no link at the block's levels.
     *
     * The menu is read through the menu store, as the block's `DruxtMenu` reads it. When it is empty, the block
     * renders nothing, not even its label, as Drupal renders an empty menu block. It is sent in the payload.
     */
    const menuEmpty = ref(false)

    /** The menu of a menu block, such as `main`, when `@druxt/menu` is installed. */
    const menuOf = (block?: DruxtBlockPlacement): string | undefined => {
      const { plugin, pluginId } = pluginParts(block?.attributes.plugin || '')
      return plugin === 'system_menu_block' && getDruxtStores().druxtMenu ? pluginId : undefined
    }

    /**
     * The placement that was read. It is set on a prerender only.
     *
     * It is for a generated site's client navigation, which loads no state.
     */
    const copy = ref<DruxtBlockPlacement | undefined>()

    /** The placement the block last read. The block keeps rendering it while a cache clear's read is out. */
    const last = shallowRef<DruxtBlockPlacement | undefined>()

    /** The placement: the one given, or the one that was read. */
    const placement = computed<DruxtBlockPlacement | undefined>(() => {
      if (props.block) return props.block
      if (!read.value) return undefined
      const [key, uuid] = JSON.parse(read.value) as [string, string]
      return placements.state.value[key]?.find((block) => block.id === uuid) || copy.value || (last.value?.id === uuid ? last.value : undefined)
    })

    // The module's context, kept from the hooks. A read after a cache clear goes through it.
    let module: DruxtModuleContext | undefined
    // A cache clear, such as the one a sign-in or a sign-out makes, empties the page's placements at the next read.
    // A block that read its own placement then reads it again, as 1.x read it again, and renders what it has until
    // the answer arrives. A block that is given its placement reads none, and a menu block then reads its menu again:
    // one with no link before can have some for the visitor who signed in. This runs in the browser.
    if (import.meta.client) {
      watch(placement, (shown) => {
        if (shown && !props.block) last.value = shown
      }, { immediate: true })
      const store = useDruxtStore()
      watch(() => store.resources, () => {
        if (module && (props.block ? menuOf(props.block) : !copy.value)) void module.refresh()
      })

      // A new version of the placement, as a region gives it after an editor's change, has the uuid it had. Its
      // wrapper and its menu are then found again. Its attributes are not among the inputs, because the inputs are the
      // key of the block's data in the payload.
      watch(() => props.block, (block, before) => {
        if (module && block && block.id === before?.id && JSON.stringify(block.attributes) !== JSON.stringify(before.attributes)) void module.refresh()
      })
    }

    // The block provides its placement to the components inside it. It also provides the settings it records for
    // them: a Views block's own page size.
    provide(DRUXT_BLOCK, {
      block: placement,
      settings: computed(() => {
        const block = placement.value
        const size = Number(block?.attributes.settings.items_per_page)
        return pluginParts(block?.attributes.plugin || '').plugin === 'views_block' && size > 0 ? { itemsPerPage: size } : {}
      }),
    })

    /**
     * The block's module contract.
     *
     * It has the wrapper candidates, the read of a placement by id or uuid, when the block renders nothing, and what
     * the payload holds. The core module runs it, as it ran 1.x's `druxt` option.
     */
    const contract: DruxtModuleContract = {
      /**
       * Gets the wrapper candidates, which are 1.x's.
       *
       * The plugin with its derivative comes first, then the plugin alone. Each is named by region and theme as well.
       * `Default` comes last.
       *
       * @example <caption>Wrapper candidates for Umami's branding block</caption> @lang js
       * ['DruxtBlockSystemBrandingBlockHeaderUmami', 'DruxtBlockSystemBrandingBlockHeader', 'DruxtBlockSystemBrandingBlockUmami', 'DruxtBlockSystemBrandingBlock', 'DruxtBlockDefault']
       *
       * @example <caption>Wrapper candidates for a menu block, whose derivative is the menu</caption> @lang js
       * ['DruxtBlockSystemMenuBlockMainHeaderUmami', 'DruxtBlockSystemMenuBlockMainHeader', 'DruxtBlockSystemMenuBlockMainUmami', 'DruxtBlockSystemMenuBlockHeaderUmami', 'DruxtBlockSystemMenuBlockMain', 'DruxtBlockSystemMenuBlockHeader', 'DruxtBlockSystemMenuBlockUmami', 'DruxtBlockSystemMenuBlock', 'DruxtBlockDefault']
       */
      componentOptions: (): DruxtComponentOptionSets => {
        const block = placement.value
        if (!block) return []
        const { plugin, pluginId } = pluginParts(block.attributes.plugin || '')
        const { region, theme } = block.attributes
        return [
          ...(pluginId ? [[plugin, pluginId, region, theme], [plugin, pluginId, theme]] : []),
          [plugin, region, theme],
          [plugin, theme],
          ['default'],
        ]
      },

      /**
       * Reads the placement by its uuid or its id, unless the placement is given.
       *
       * It throws a 400 with `DRUXT_E08002` when none of `block`, `uuid` and `id` is given. It throws a 404 when the
       * build read no such placement.
       */
      async fetchConfig(ctx, run) {
        module = ctx
        if (props.block) {
          read.value = undefined
          copy.value = undefined
          return
        }
        const name = props.uuid || props.id
        if (!name) {
          throw createError({ statusCode: 400, statusMessage: 'Bad Request', message: `${DRUXT_E08002}: DruxtBlock needs an id, a uuid or a block to render.` })
        }

        let found
        try {
          found = await placements.one(name, ctx.lang.value)
        } catch (error) {
          if ((error as { statusCode?: number }).statusCode !== 404) throw error
          throw createError({ statusCode: 404, statusMessage: 'Not Found', message: `404: No block placement '${name}' was found among the placements the build read.` })
        }

        // Another id, uuid or language has its own read by now, which sets these.
        if (!run.current()) return
        read.value = JSON.stringify([found.key, found.placement.id])
        copy.value = import.meta.prerender ? found.placement : undefined
      },

      /**
       * Reads a menu block's menu, when `@druxt/menu` is installed.
       *
       * The menu is read through the menu store, under the block's language and with the site's settings. The block's
       * `DruxtMenu` reads it the same way, so the two share one read.
       *
       * A menu with no link at the block's levels makes the block empty. A block that was empty stays so until the
       * answer to a new read arrives.
       *
       * A read that fails in any way but a refusal throws. So the block renders its error, as the `DruxtMenu` would.
       *
       * @param ctx - The module context, whose language and client the read takes.
       * @param _settings - The module's settings, which the read does not use.
       * @param run - The run, which sets nothing once a newer one has started.
       */
      async fetchData(ctx, _settings, run) {
        const block = placement.value
        const name = menuOf(block)
        const useMenuStore = getDruxtStores().druxtMenu
        if (!block || !name || !useMenuStore) {
          menuEmpty.value = false
          return
        }

        const store = useMenuStore(nuxtApp.$pinia) as unknown as MenuStore
        const site = (settings.menu || {}) as { source?: string, query?: Record<string, unknown> }
        const links = await store.get({ name, prefix: ctx.lang.value || '', source: site.source, query: site.query }, ctx.client)
        if (!run.current()) return
        const level = Math.max(Number(block.attributes.settings.level) || 1, 1)
        const depth = Number(block.attributes.settings.depth) || 0

        // The menu's links are flat and carry no level. So each link's level is counted from its parents, and a top
        // link is at level 1.
        const parents = new Map((links || []).map((link) => [link.id, link.parent]))
        const levelOf = (id: string, seen = 0): number => {
          const parent = parents.get(id)
          return parent && parents.has(parent) && seen < parents.size ? 1 + levelOf(parent, seen + 1) : 1
        }

        menuEmpty.value = ![...parents.keys()].some((id) => levelOf(id) >= level && (!depth || levelOf(id) < level + depth))
      },

      /** Gets what the wrapper receives, beside the language and the model. */
      propsData: () => ({ block: placement.value }),

      /**
       * Gets the slots. The default slot is empty, so a block without a wrapper has no output of its own.
       *
       * The development tools list the wrappers it looked for.
       */
      slots: () => ({ default: () => [] }),

      /**
       * Tells whether the block has nothing to render. Such a block leaves no element, whatever the site set on it.
       *
       * A block has nothing to render when:
       *
       * - It has no placement.
       * - It read its own placement, which has a condition the frontend cannot check, such as a role.
       * - Its plugin is a silent one, such as the status messages.
       * - It is block content with no content dependency.
       * - It is the bundled branding with no part to show.
       * - It is a page title block with no label to render, or another component holds the page's title.
       * - Its bundled wrapper hands off to a module the site does not install.
       * - It is a menu block whose menu has no link at the block's levels.
       * - It is the bundled language switcher on a page with no link in any language.
       * - No wrapper renders its plugin. The development tools list it.
       */
      empty: (ctx) => {
        const block = placement.value
        if (!block) return true
        if (unchecked(ctx, block)) return true
        const { plugin } = pluginParts(block.attributes.plugin || '')

        // The bundled silent wrapper renders nothing. A site's own wrapper for the plugin decides for itself.
        if (DRUXT_SILENT_BLOCK_PLUGINS.includes(plugin) && isBundled(ctx, silentWrapper(plugin))) return true
        if (plugin === 'block_content' && !blockContentTarget(block.attributes.dependencies)) return true

        // The bundled branding has no part to show, as on a backend that publishes no site settings.
        if (plugin === 'system_branding_block' && isBundled(ctx, 'DruxtBlockSystemBrandingBlock') && !Object.keys(brandingParts(block, (settings.site || {}) as DruxtSiteSettings)).length) return true
        if (plugin === 'page_title_block') {
          // Without the route's label, the bundled page title has nothing to render. So it does not claim the title,
          // and a site's own full entity keeps its `h1`.
          if (isBundled(ctx, 'DruxtBlockPageTitleBlock') && !routeLabel()) return true
          // With no wrapper, as with `wrapper: false`, the block renders nothing, so it does not claim the title either.
          if (ctx.wrapper.value === 'DruxtWrapper') return true
          if (!pageTitle.claim('page_title_block')) return true
        }

        // A bundled wrapper whose module is missing renders nothing, so the block renders nothing too. A site's own
        // wrapper decides for itself.
        const handoff = DRUXT_BLOCK_HANDOFFS[plugin]
        const missing = !!handoff && isBundled(ctx, handoff.wrapper) && !registered(handoff.component)
        noteHandoff(ctx, missing ? handoff : undefined)
        if (missing) return true

        if (plugin === 'system_menu_block' && isBundled(ctx, 'DruxtBlockSystemMenuBlock') && menuEmpty.value) return true
        if (plugin === 'language_block' && isBundled(ctx, 'DruxtBlockLanguageBlock') && switcher.empty(ctx.lang.value)) return true

        const size = Number(block.attributes.settings.items_per_page)
        notePageSize(ctx, plugin === 'views_block' && isBundled(ctx, 'DruxtBlockViewsBlock') && size > 0 ? size : undefined)

        // `DruxtWrapper` is what resolves when no wrapper renders the plugin.
        return ctx.wrapper.value === 'DruxtWrapper'
      },

      /**
       * Gets the root's attributes: the classes `druxt-block` and the plugin's class, and in development the
       * placement's anchors.
       */
      wrapperAttrs: (ctx) => {
        const block = placement.value
        const names = classes({ element: 'block', plugin: pluginParts(block?.attributes.plugin || '').plugin || undefined })
        return {
          ...(names.length ? { class: names } : {}),
          ...(anchors.enabled && block ? entityAnchors(block.type, block.id, ctx.lang.value) : {}),
        }
      },

      /** What a wrapper created by the development template tool starts with. */
      template: {
        debug: 'block',
        from: '@druxt/blocks/runtime',
        props: 'druxtBlockProps',
        composable: { name: 'useDruxtBlock', use: ['block', 'settings'] },
      },

      /**
       * What the payload holds: where a placement that was read by id or uuid is held, and whether the menu is empty.
       *
       * The placements themselves are sent once, in state. A prerender sends the placement too, because a generated
       * site's page payload carries no state.
       */
      // A server render that is not a prerender sends no copy, not even an empty key. The browser reads a copy when
      // one is sent.
      state: import.meta.server && !import.meta.prerender ? { read, menuEmpty } : { read, copy, menuEmpty },

      /**
       * Tells whether the payload can be restored.
       *
       * It cannot when the page does not hold the placement, as with the shared entry of another prerendered page.
       * That is a miss, and the placement is read again.
       */
      restore: (ctx) => {
        module = ctx
        return !(read.value && !props.block && !placement.value)
      },

      /** Every input the placement depends on. Core adds the language. */
      watch: () => [props.id, props.uuid, props.block?.id],
    }

    return useDruxtModule(props, contract)
  },
})
