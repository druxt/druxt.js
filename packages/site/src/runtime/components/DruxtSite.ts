import { computed, defineComponent, h, ref, resolveComponent, toRaw, watch } from 'vue'
import type { Component } from 'vue'
import { NuxtPage } from '#components'
import { useHead, useNuxtApp } from '#imports'
import { druxtModuleEmits, druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'
import { getDruxtStores } from '@druxt/core/registry'
import { isMapKey } from '@druxt/core/routes'
import { useDruxtSettings } from '@druxt/core/settings'
import type { DruxtSlot, DruxtSlots } from '@druxt/core/types'
import { useDruxtPlacements } from '@druxt/blocks/runtime'
import type { DruxtBlockPlacement } from '@druxt/blocks/runtime'
import { DRUXT_E11001, DRUXT_E11004 } from '../errors'
import type { DruxtSiteSettings } from '../types'

/** Whether this process has warned that the site has no theme. */
let warnedTheme = false

/**
 * The themes this process has warned about, because no region rendered for them holds the main block.
 *
 * For such a theme the page renders after the regions.
 */
const warnedUnplaced = new Set<string>()

/**
 * The themes this process has warned about, because the site serves no placements for them. Each is held with its
 * language.
 *
 * Such a theme has no regions, so the page renders alone.
 */
const warnedUnserved = new Set<string>()

/** Gets the distinct values, each where it first appears. Empty values are removed. */
const distinct = (values: string[]): string[] => values.filter((value, index) => value && values.indexOf(value) === index)

/**
 * The DruxtSite component renders a Drupal theme's block regions. That is the whole page, as Drupal lays it out.
 *
 * The theme is the `theme` prop. Without the prop, it is `site.theme` in Druxt's settings. The build reads that
 * setting from the block placements when the site sets none.
 *
 * The regions are `site.regions`, in that order. Without that setting, they are the distinct regions of the theme's
 * placements, in the order they appear. The regions in `site.regionsHidden` are left out either way.
 *
 * The `v-model` is the regions. A list the parent gives through it renders in place of these, in its order, as 1.x
 * rendered its `value`. A parent that binds `v-model` without a list gets the regions the site renders.
 *
 * Each region is a `DruxtBlockRegion`, in a slot of its name. The default slot renders them all.
 *
 * The page's content renders in the content region, through the theme's main block. The page renders after the
 * regions instead when no rendered region holds the main block. That happens when the theme has no regions, or when
 * the site hid the content region. So a site never loses its page.
 *
 * A theme the site serves no placements for has no regions, whatever `site.regions` lists. That is a theme Drupal
 * places no blocks in, or an admin theme that `druxt.blocks.themes` does not list.
 *
 * It sets the head's title template from `site.name`, and the favicon from `site.favicon`, when the settings have
 * them. A page's title then reads `Page | Site`. The front page's title is the site's name and slogan, as Drupal
 * titles it.
 *
 * Drupal places blocks in regions, and says nothing about where a region is on the page. A wrapper named for the
 * theme, such as `DruxtSiteUmami`, lays the regions out.
 *
 * @slot default { regions, theme } - Every region, or the template used in place of a wrapper component.
 * @slot [region] - One region, by its machine name, such as `header`.
 *
 * @see https://druxtjs.org/modules/site
 *
 * @example @lang vue
 * <DruxtSite theme="umami" />
 *
 * @example <caption>DruxtSite wrapper component boilerplate, DruxtSiteUmami.vue</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtSiteProps)
 * const { regions } = useDruxtSite(props)
 * </script>
 *
 * <template>
 *   <div class="site">
 *     <header><slot name="header" /></header>
 *     <main><slot name="content" /></main>
 *     <footer><slot name="footer" /></footer>
 *   </div>
 * </template>
 *
 * @example <caption>DruxtSite default slot (template injection)</caption> @lang vue
 * <DruxtSite>
 *   <template #default="{ regions, theme }">
 *     <DruxtBlockRegion v-for="region in regions" :key="region" :name="region" :theme="theme" />
 *   </template>
 * </DruxtSite>
 */
export default defineComponent({
  name: 'DruxtSite',

  props: {
    ...druxtModuleProps,
    /**
     * The machine name of the Drupal theme whose block layout the site renders, such as `umami`.
     *
     * Without it, the theme is `site.theme` from Druxt's settings. The build reads that setting from the placements
     * when the site sets none.
     *
     * @example @lang vue
     * <DruxtSite theme="olivero" />
     */
    theme: { type: String, default: undefined },
  },

  // The list is spread, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup(props) {
    // These are read in `setup()`. A hook awaits, and after an await it is outside the Nuxt context, where a
    // composable throws.
    const nuxtApp = useNuxtApp()
    const placements = useDruxtPlacements()
    const settings = useDruxtSettings()

    // The blocks module registers the region component globally. It is resolved here, so a component registered on
    // this one is found too.
    //
    // The page component is imported, not resolved. Nuxt registers it for templates, and a render function's
    // `resolveComponent()` does not find it on the server.
    const Region = resolveComponent('DruxtBlockRegion') as Component | string

    // The router's store, when @druxt/router is installed. It tells whether this is the front page. The site never
    // depends on the router.
    const useRouterStore = getDruxtStores().druxtRouter
    const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: { isHomePath?: boolean } } : undefined

    /** The site's settings, from Drupal and from the site's config. */
    const site = computed(() => (settings.site || {}) as Partial<DruxtSiteSettings>)

    /** The theme: the prop, or the settings' theme without one. */
    const theme = computed(() => props.theme || site.value.theme)

    /** The regions the site renders, in order. */
    const regions = ref<string[]>([])

    /** Whether the page renders after the regions. It does when no rendered region holds the theme's main block. */
    const pageUnplaced = ref(false)

    // The regions the parent gave through `v-model` render in place of the site's own. A list this instance set on the
    // model comes back through the prop, and is not the parent's.
    let fetched: unknown
    const owned = ref(Array.isArray(props.modelValue))
    watch(() => props.modelValue, (value) => {
      if (Array.isArray(value) && toRaw(value) !== toRaw(fetched)) owned.value = true
    })

    /** Sets the site's own regions on the model, unless the parent gave its own. */
    const publish = (ctx: DruxtModuleContext) => {
      if (owned.value) return
      if (ctx.model.value && toRaw(ctx.model.value) !== toRaw(fetched)) return
      fetched = regions.value
      ctx.model.value = regions.value
    }

    // The head gets a title template with the site's name, and the favicon, when the settings have them. The front
    // page is titled as Drupal titles it: the site's name and its slogan, not the label of the home path.
    const home = computed(() => !!routerStore?.route?.isHomePath)
    useHead(computed(() => {
      const { name, slogan, favicon } = site.value

      // `home` is read here, in the computed, and not in the template function, which runs later. So the head
      // resolves again when the route arrives.
      const front = home.value
      const titleTemplate = (title?: string | null): string | null => {
        if (front) return [name, slogan].filter(Boolean).join(' | ') || title || null
        return title ? (name ? `${title} | ${name}` : title) : name || null
      }

      return {
        ...(name ? { titleTemplate } : {}),
        ...(favicon ? { link: [{ rel: 'icon', href: favicon }] } : {}),
      }
    }))

    /**
     * The site's module contract.
     *
     * It has the wrapper candidates, the read of the regions, a slot for each region, and what the payload holds. The
     * core module runs it, as it ran 1.x's `druxt` option.
     */
    const contract: DruxtModuleContract = {
      /**
       * The wrapper candidates: the theme, then `Default`.
       *
       * @example <caption>The candidates for the Umami theme</caption> @lang js
       * [['umami'], ['default']]
       *
       * @example <caption>The wrapper names they resolve to, in order</caption> @lang js
       * ['DruxtSiteUmami', 'DruxtSiteDefault']
       */
      componentOptions: () => [[theme.value], ['default']],

      /**
       * Reads the regions.
       *
       * They are the list the parent gave through `v-model`. Without one, they are the settings' list, or else the
       * distinct regions of the theme's placements, less the hidden regions. The model then gets them.
       *
       * The placements are read in both cases, to find the main block's region. It is the same read the regions make.
       *
       * Without a theme there are no regions, and the site warns once with `DRUXT_E11001`.
       *
       * A theme the site serves no placements for has no regions either. Development warns once with `DRUXT_E11004`.
       * Any other failed read of the placements is thrown, and the site renders its error.
       */
      async fetchData(ctx) {
        const name = theme.value
        if (!name) {
          regions.value = []
          pageUnplaced.value = true
          if (!warnedTheme) {
            warnedTheme = true
            nuxtApp.$druxt.log.warn(`${DRUXT_E11001}: DruxtSite has no theme, so it renders the page alone. Set druxt.site.theme, give the theme prop, or let the build read the block placements.`)
          }
          return
        }

        let all: DruxtBlockPlacement[]
        try {
          all = await placements.get(name, ctx.lang.value)
        } catch (error) {
          // The placements' reader answers not found, with no read of Drupal, for a theme or a language the site
          // serves no placements for. Any other failure is a read that failed, and it stays an error.
          if ((error as { statusCode?: number }).statusCode !== 404) throw error

          // No region is rendered, not even one the site lists. Each would ask for the same placements, and render
          // the same answer in the page's place.
          regions.value = []
          pageUnplaced.value = true
          const lang = ctx.lang.value
          const key = `${name}:${lang || '-'}`
          if (import.meta.dev && !warnedUnserved.has(key)) {
            warnedUnserved.add(key)
            nuxtApp.$druxt.log.warn(`${DRUXT_E11004}: The site serves no block placements for the ${name} theme${lang ? ` in ${lang}` : ''}, so DruxtSite renders no regions and the page alone. Drupal may place no blocks in it, or it may be an admin theme that druxt.blocks.themes does not list. Set druxt.site.theme to a theme with placements, or list an admin theme in druxt.blocks.themes.`)
          }
          return
        }

        const declared = site.value.regions
        const hidden = site.value.regionsHidden || []
        regions.value = owned.value
          ? [...(props.modelValue as string[] | undefined) || []]
          : (declared?.length ? declared : distinct(all.map((block) => block.attributes.region))).filter((region) => !hidden.includes(region))
        publish(ctx)

        // The page renders in the region of the theme's main block, when that block is enabled. When no rendered
        // region holds it, the page renders after the regions.
        const main = all.find((block) => block.attributes.plugin === 'system_main_block' && block.attributes.status !== false)
        pageUnplaced.value = !main || !regions.value.includes(main.attributes.region)
        if (import.meta.dev && pageUnplaced.value && regions.value.length && !warnedUnplaced.has(name)) {
          warnedUnplaced.add(name)
          nuxtApp.$druxt.log.warn(`${DRUXT_E11004}: No region DruxtSite renders for ${name} holds the theme's main block${main ? `, which is in ${main.attributes.region}` : ''}, so the page renders after the regions. Place the main block in a rendered region, or render it with druxt.site.regions.`)
        }
      },

      /**
       * Gets what the wrapper receives, beside the language and the model.
       *
       * `props` is 1.x's map of the `DruxtBlockRegion` props of each region. It is for a 1.x wrapper that binds
       * `props[region]`. A 2.x wrapper uses `regionProps()`.
       *
       * @param ctx - The module context, whose language each region's props carry.
       *
       * @example @lang js
       * { regions: ['header', 'content', 'footer'], theme: 'umami', pageUnplaced: false, props: { header: { name: 'header', theme: 'umami', langcode: 'en' }, … } }
       */
      propsData: (ctx) => ({
        regions: regions.value,
        theme: theme.value,
        pageUnplaced: pageUnplaced.value,
        props: Object.fromEntries(regions.value.map((region) => [region, { name: region, theme: theme.value, langcode: ctx.lang.value }])),
      }),

      /**
       * Gets the slots.
       *
       * There is one slot for each region, named by the region's machine name. The default slot renders every region
       * in order. It then renders the page, when no rendered region holds the main block. With no regions, the default
       * slot renders the page alone.
       *
       * A region named `__proto__`, `hasOwnProperty` or a key Vue keeps for itself, such as `__v_raw`, has no slot of
       * its own, because a map of slots can hold none under such a name.
       *
       * A region takes the attributes its slot is rendered with, such as `<slot name="header" class="top" />`. It has
       * a ref on the site, named for the region, as in 1.x.
       *
       * @param ctx - The module context, whose language each region renders in.
       *
       * @example <caption>Three regions of the theme, by name, in a wrapper</caption> @lang vue
       * <template>
       *   <div>
       *     <slot name="header" />
       *     <slot name="content" />
       *     <slot name="footer" />
       *   </div>
       * </template>
       */
      slots: (ctx) => {
        const slots: DruxtSlots = {}
        // A region takes the attributes its slot is rendered with, and has a ref on the site named for it, as in 1.x.
        // Vue renders a slot in the context of the component that gave it, which is the site. A region named as a key a
        // map can't hold, such as `__proto__`, gets no ref.
        const render = (region: string): DruxtSlot => (attrs) => h(Region as Component, { ...attrs, key: region, ...(isMapKey(region) ? { ref: region } : {}), name: region, theme: theme.value, langcode: ctx.lang.value })
        for (const region of regions.value) {
          // A region's machine name is Drupal's own. A map can hold no slot under one such as `__proto__`, so such a
          // region renders in the default slot alone.
          if (isMapKey(region)) slots[region] = render(region)
        }
        slots.default = (attrs) => [...regions.value.map((region) => (isMapKey(region) ? slots[region]! : render(region))(attrs)), ...(pageUnplaced.value ? [h(NuxtPage)] : [])]
        return slots
      },

      /** What a wrapper created by the development template tool starts with. */
      template: {
        debug: '{ regions, theme }',
        from: '@druxt/site/runtime',
        props: 'druxtSiteProps',
        composable: { name: 'useDruxtSite', use: ['regions', 'theme', 'regionProps'] },
      },

      /**
       * The regions, and whether the page renders after them.
       *
       * Both are sent in the payload, so a hydrated page reads nothing for them.
       */
      state: { regions, pageUnplaced },

      /** Sets the restored regions on the model, unless the parent gave its own. */
      restore: (ctx) => { publish(ctx) },

      /** Every input the regions depend on. Core adds the language. */
      watch: () => [props.theme, site.value.theme, (site.value.regions || []).join(','), (site.value.regionsHidden || []).join(','), owned.value ? ((props.modelValue as string[] | undefined) || []).join(',') : null],
    }

    return useDruxtModule(props, contract)
  },
})
