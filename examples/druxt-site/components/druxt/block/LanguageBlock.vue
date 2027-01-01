<template>
  <div v-if="!$fetchState.pending">
    <ul>
      <li
        v-for="language of languages.data.filter((o) => typeof o === 'object')"
        :key="language.attributes.drupal_internal__id"
      >
        <NuxtLink
          :to="{
            path:
              paths[language.attributes.drupal_internal__id] ||
              homePath(language.attributes.drupal_internal__id),
            query: $route.query,
          }"
          v-text="language.attributes.label"
        />
      </li>
    </ul>
  </div>

  <div v-else />
</template>

<script>
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { DruxtBlocksBlockMixin } from 'druxt-blocks'
import { entityPath } from '~/utils/entityPath'

export default {
  mixins: [DruxtBlocksBlockMixin],

  data: () => ({
    languages: undefined,
    // The page this one is in each language, by langcode.
    paths: {},
    // The path of the page those links were made for.
    pathsFor: undefined,
  }),

  async fetch() {
    const resourceType = 'configurable_language--configurable_language'
    const query = new DrupalJsonApiParams()
      .addFilter('drupal_internal__id', ['und', 'zxx'], 'NOT IN')
      .addFields(resourceType, ['drupal_internal__id', 'label'])
    this.languages = await this.$store.dispatch('druxt/getCollection', {
      type: resourceType,
      query,
    })

    const langcodes = this.languages.data
      .filter((o) => typeof o === 'object')
      .map((language) => language.attributes.drupal_internal__id)
    // The page can change while the links are made, and Nuxt doesn't start a fetch again while one runs. So they
    // are made again until the page they were made for is the page the block is on.
    let path, paths
    do {
      path = this.$route.path
      paths = await Promise.all(
        langcodes.map((langcode) =>
          this.pathIn(langcode).catch(() => undefined),
        ),
      )
    } while (path !== this.$route.path)
    this.paths = Object.fromEntries(
      langcodes.map((langcode, index) => [langcode, paths[index]]),
    )
    this.pathsFor = path
  },

  watch: {
    // The block stays as the page changes, so its links are made again.
    '$route.path': 'makeLinks',
  },

  methods: {
    // Nuxt keeps a fetch pending for 200 ms at least, and a `$fetch()` in that time gives back the fetch that is
    // ending, whose links are made already. So once it settles, links made for another page are made again.
    async makeLinks() {
      await this.$fetch()
      if (this.pathsFor !== this.$route.path) await this.$fetch()
    },

    // The language's front page, under the URL prefix Drupal serves it at, which needn't be its langcode.
    homePath(langcode) {
      const prefix = this.$druxt.urlPrefix(langcode)
      return prefix ? `/${prefix}` : '/'
    },

    // The page this one is in a language. An entity is at its translation's alias, and any other page Drupal serves,
    // a view, is at the same path under the language's prefix. Nothing for a page that isn't Drupal's, and the
    // link then goes to the language's front page.
    async pathIn(langcode) {
      const { name, path } = this.$route
      if (!(name || '').startsWith('druxt-router')) return undefined

      const route = await this.$store.dispatch('druxtRouter/getRoute', path)
      if (!route || route.error || route.isHomePath) return undefined

      // An entity without a translation gives the language it has, and so the page it is on.
      if (route.type === 'entity') {
        const { type, uuid: id } = route.props
        const { data } = await this.$store.dispatch('druxt/getResource', {
          type,
          id,
          prefix: langcode,
        })
        return entityPath(this.$druxt, data)
      }

      // The path without the prefix it is under, which is a whole path segment.
      const current = this.$druxt.urlPrefix(
        (route.props || {}).langcode || this.$route.meta.langcode,
      )
      const bare =
        current && (path === `/${current}` || path.startsWith(`/${current}/`))
          ? path.slice(current.length + 1)
          : path
      const prefix = this.$druxt.urlPrefix(langcode)
      return prefix ? `/${prefix}${bare}` : bare || '/'
    },
  },
}
</script>
