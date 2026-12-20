<template>
  <component
    :is="wrapper.component"
    v-bind="wrapper.props"
  >
    <!-- Label: Above -->
    <div v-if="$scopedSlots['label-above']">
      <slot name="label-above" />
    </div>

    <!-- Label: Inline -->
    <slot
      v-if="$scopedSlots['label-inline']"
      name="label-inline"
    />

    <!-- Items -->
    <component
      :is="link.component"
      v-for="(link, key) of links"
      :key="key"
      v-bind="link.props"
    >
      {{ link.title }}
    </component>
  </component>
</template>

<script>
import { getLinkUrl } from 'druxt'
import { deprecated, DruxtFieldMixin } from 'druxt-entity'

/**
 * Renders a link field's items as HTML anchors or NuxtLink components.
 * @deprecated in druxt-entity:0.16.0 and is removed from druxt-entity:2.0.0.
 *   Use a field wrapper component resolved by the component suggestion system instead.
 * @see https://druxtjs.org/modules/entity/deprecations#druxtfieldlink
 */
export default {
  name: 'DruxtFieldLink',

  mixins: [DruxtFieldMixin],

  /** */
  computed: {
    /**
     * Array of Link components and properties.
     *
     * @type {object[]}
     *
     * @example @lang js
     * [
     *   // External URL.
     *   {
     *     component: 'a',
     *     props: {
     *       href: 'https://example.com'
     *     }
     *   },
     *   // Internal path.
     *   {
     *     component: 'nuxt-link',
     *     props: {
     *       to: '/'
     *     }
     *   }
     * ]
     */
    links() {
      const links = []

      for (const key in this.items) {
        const link = this.items[key]

        links[key] = {
          component: false,
          title: this.items[key].title,
          props: {}
        }

        // The URL comes from resolvable_uri when Drupal gives it, so a link
        // keeps its language prefix and alias.
        const url = getLinkUrl(link)

        // Use <span> for links with no URL, such as <nolink>.
        if (!url) {
          links[key].component = 'span'
        }

        // Use <a> for absolute URLs.
        else if (/^(?:[a-z]+:)?\/\//i.test(url)) {
          links[key].component = 'a'
          links[key].props.href = url
        }

        // Use <nuxt-link> for relative links.
        else {
          links[key].component = 'nuxt-link'
          links[key].props.to = url
        }
      }

      return links
    }
  },

  mounted() {
    deprecated('druxtfieldlink')
  },
}
</script>
