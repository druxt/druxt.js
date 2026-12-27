import { computed, defineComponent, h } from 'vue'
import type { VNode } from 'vue'
import { druxtLink, useDruxtClasses, useDruxtFileUrl, useDruxtLanguages } from '@druxt/core/runtime'
import { useDruxtSettings } from '@druxt/core/settings'
import { druxtBlockProps } from '../../props'
import { brandingParts } from '../../utils/branding'
import type { DruxtSiteSettings } from '../../utils/branding'
import { useDruxtBlockLabel } from '../../utils/label'


/**
 * The default for the site branding block, `system_branding_block`.
 *
 * It renders the parts the block's settings turn on, as Drupal renders them:
 *
 * - `use_site_name` renders `a.druxt-branding__name`. It links to the front page, under the language's prefix. Its
 *   text is the site's name from `useDruxtSettings().site.name`, or the block's label without one.
 * - `use_site_logo` renders `img.druxt-branding__logo` from `site.logo`. The URL comes from core's
 *   `useDruxtFileUrl()`.
 * - `use_site_slogan` renders `p.druxt-branding__slogan` from `site.slogan`.
 *
 * The logo's URL is on the site, through `proxy.files`, for a path in the files directory. Any other path is absolute,
 * on `druxt.filesUrl` or the backend. A theme's logo, such as `/core/themes/olivero/logo.svg`, is such a path. On a
 * static build the URL is always absolute.
 *
 * With no part to show, the block renders nothing, not even its element. That happens on a backend that publishes no
 * site settings.
 *
 * A visible label renders as `h2.druxt-block__label` before the parts.
 *
 * It has no root element of its own. The block renders its element around it.
 */
export default defineComponent({
  name: 'DruxtBlockSystemBrandingBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: {
    ...druxtBlockProps,
    /** The block's language, whose prefix the name links home under. */
    langcode: { type: String, default: undefined },
  },
  setup(props) {
    const settings = useDruxtSettings()
    const classes = useDruxtClasses()
    const { languages } = useDruxtLanguages()

    // Core's file URL resolver. A path in the files directory resolves to the site, through the files proxy. Any other
    // path is absolute, on `druxt.filesUrl` or the backend, as every path is on a static build.
    const fileUrl = useDruxtFileUrl()

    const site = computed(() => (settings.site || {}) as DruxtSiteSettings)

    /**
     * The front page, under the language's prefix.
     *
     * The langcode is used as the prefix when the site's languages are not known.
     */
    const home = computed(() => {
      if (!props.langcode) return '/'
      const prefix = languages.value.find((language) => language.langcode === props.langcode)?.prefix ?? props.langcode
      return prefix ? `/${prefix}` : '/'
    })

    /** The attributes of one part: its classes, and any more that are given. */
    const attrs = (part: 'name' | 'logo' | 'slogan', more: Record<string, unknown> = {}) => {
      const names = classes({ element: 'branding', part })
      return { ...(names.length ? { class: names } : {}), ...more }
    }

    const labelled = useDruxtBlockLabel()

    return () => {
      const shown = brandingParts(props.block, site.value)
      const settingsOf = props.block?.attributes.settings || {}
      const name = site.value.name || (typeof settingsOf.label === 'string' ? settingsOf.label : '')
      const parts: VNode[] = []
      if (shown.logo) parts.push(h('img', attrs('logo', { src: fileUrl(shown.logo).url, alt: name })))
      if (shown.name) parts.push(druxtLink(home.value, attrs('name', { rel: 'home' }), shown.name))
      if (shown.slogan) parts.push(h('p', attrs('slogan'), shown.slogan))
      return parts.length ? labelled(props.block, parts) : null
    }
  },
})
