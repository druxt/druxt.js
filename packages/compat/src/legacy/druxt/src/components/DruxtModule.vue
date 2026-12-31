<script>
import { pascalCase, splitByCase } from 'scule'
import Vue from 'vue'

import DruxtWrapper from './DruxtWrapper.vue'

/**
 * Whether JSON holds a value well enough to compare two of them.
 *
 * A function or a symbol writes as `undefined`, a Map or a Set as `{}`, and
 * NaN as `null`, so two different values can write the same text. Anything
 * JSON does not hold exactly is compared by identity instead.
 *
 * `undefined` is comparable. JSON leaves out an undefined property, as a prop
 * does, which makes `{ included: undefined }` the same propsData as `{}`. In
 * an array it writes as `null`, so there it is not.
 *
 * @private
 *
 * @param {*} value - The value to check.
 * @param {WeakSet} [seen] - Objects already visited, so a cycle ends the walk.
 *
 * @returns {boolean} Whether JSON.stringify represents the value exactly.
 */
const isComparable = (value, seen = new WeakSet()) => {
  if (value === null || value === undefined) return true

  const type = typeof value
  if (type === 'string' || type === 'boolean') return true
  if (type === 'number') return Number.isFinite(value)
  if (type !== 'object') return false

  if (seen.has(value)) return false
  seen.add(value)

  if (Array.isArray(value))
    return value.every((item) => item !== undefined && isComparable(item, seen))

  // A Map, a Set, a Date or any class instance writes as something other than
  // itself.
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false

  return Object.values(value).every((item) => isComparable(item, seen))
}

/**
 * Whether rebuilt propsData differs from what the wrapper already has.
 *
 * Values that cannot be compared count as changed, so a rebuild is skipped
 * only when the two are known to match.
 *
 * @private
 *
 * @param {object} current - The propsData the wrapper holds.
 * @param {object} next - The propsData the module's callback just produced.
 *
 * @returns {boolean} Whether the wrapper needs the new propsData.
 */
const hasChanged = (current = {}, next = {}) => {
  const keys = [...new Set([...Object.keys(current), ...Object.keys(next)])]
  return keys.some((key) => {
    if (current[key] === next[key]) return false
    if (!isComparable(current[key]) || !isComparable(next[key])) return true
    try {
      return JSON.stringify(current[key]) !== JSON.stringify(next[key])
    } catch (err) {
      return true
    }
  })
}

/**
 * The DruxtModule component renders a Druxt module; import and extend the
 * component to build your own module.
 *
 * The component provides access to the Druxt Wrapper theming and fetch system
 * via the druxt settings object.
 *
 * A module that keeps what it fetched in the Vuex store can say so with
 * `stored`, which returns a `key` for what the module shows and whether the
 * store still `held` it. In the browser, a flush that removes it, such as
 * `druxt/clearCache`, makes the module fetch again. Until the answer arrives,
 * the module shows what it has.
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @example @lang js
 * import DruxtModule from 'druxt/components/DruxtModule.vue'
 * export default {
 *   name: 'DruxtCustomModule',
 *   extends: DruxtModule,
 *   druxt: {
 *     async fetchConfig() {},
 *     async fetchData(settings) {},
 *     componentOptions: () => ([['Default']]),
 *     propsData: ({ model }) => ({ value: model }),
 *     stored: ({ $store, lang, uuid }) => {
 *       const page = ($store.state.druxt.resources['node--page'] || {})[uuid]
 *       return { key: uuid, held: !!(page || {})[lang] }
 *     },
 *     slots(h) {
 *       return {
 *         default: (attrs) => h('div', { attrs }, [this.model])
 *       }
 *     }
 *   }
 * }
 */
export default {
  components: { DruxtWrapper },

  /** */
  props: {
    /**
     * The resource langcode.
     *
     * @example @lang vue
     * <DruxtModule langcode="en" />
     *
     * @type {string}
     */
    langcode: {
      type: String,
      default: undefined,
    },

    /**
     * The Vue.js v-model binding for the module.
     *
     * Setting a value provides the module data directly, so the Drupal
     * JSON:API fetch is skipped.
     *
     * @example @lang vue
     * <template>
     *   <DruxtModule v-model="model" />
     * </template>
     *
     * <script>
     * export default {
     *   data: () => ({ model: { foo: 'bar' } })
     * }
     *
     * @type {*}
     * @model
     */
    value: {
      // String before Boolean, or Vue reads an empty string as `true`.
      type: [Array, String, Boolean, Date, Number, Object],
      default: null,
    },

    /**
     * The wrapper component configuration.
     *
     * Used to set the wrapper component, class, style and propsData.
     *
     * @example
     * <DruxtModule
     *   :wrapper="{
     *     component: 'BCard',
     *     class: 'article-card',
     *     propsData: { noBody: true }
     *   }"
     * />
     *
     * @type {(boolean|object)}
     */
    wrapper: {
      type: [Boolean, Object],
      default: () => undefined,
    },
  },

  /**
   * @param {object} vm - The component ViewModel.
   * @param {*} vm.value - The module component model value.
   * @property {ComponentData} component - The wrapper component and propsData to be rendered.
   * @property {*} model - The module component model value.
   */
  data: ({ value }) => ({
    component: {
      $attrs: {},
      is: 'DruxtWrapper',
      options: [],
      props: {},
      propsData: {},
      settings: {},
      slots: [],
    },
    model: value,
  }),

  /**
   * Loads the Druxt module data and applies a wrapper component as required.
   *
   * If your component has an existing `fetch` method, you must manually invoke
   * the `DruxtModule.fetch()` hook.
   *
   * @example @lang js <caption>Manually invoking DruxtModule.fetch().</caption>
   * import DruxtModule from 'druxt/components/DruxtModule.vue'
   * export default {
   *   name: 'DruxtCustomModule',
   *   extends: DruxtModule,
   *   async fetch() {
   *     await DruxtModule.fetch.call(this)
   *   },
   *   druxt: {
   *     componentOptions: () => ([['Default']]),
   *     propsData: ({ model }) => ({ value: model }),
   *   }
   * }
   */
  async fetch() {
    if (!(this.$options || {}).druxt) {
      return false
    }

    // The key this fetch is for, for a module with `druxt.stored`. Once the
    // fetch settles, the module fetches again if the key changed, if the fetch
    // refused its answer for a new key or language, or if a flush happened.
    const { stored } = this.$options.druxt
    if (typeof stored === 'function')
      this._druxtFetchKey = (stored.call(this, this) || {}).key
    this._druxtStaleAnswer = false
    if (this._druxtTrackFetch) this._druxtTrackFetch()

    // The language this fetch is for. A switch while it runs, or a new key,
    // leaves its result unused, as the fetch the switch starts follows this
    // one.
    const lang = this.lang

    // Fetch configuration.
    if ((this.$options.druxt || {}).fetchConfig) {
      try {
        await this.$options.druxt.fetchConfig.call(this)
      } catch (err) {
        // A request for a language the module has left has no error to show.
        if (!this.isFetchCurrent(lang)) return
        return this.error(err)
      }
      if (!this.isFetchCurrent(lang)) return
    }

    // Build wrapper component object.
    let options = []
    const hasDefaultTemplate = !!(
      ((this.$vnode || {}).data || {}).scopedSlots || {}
    ).default
    // Load wrapper components if:
    if (
      // No default template and wrapper isn't false OR
      (!hasDefaultTemplate && this.wrapper !== false) ||
      // Default template and wrapper is set
      (hasDefaultTemplate && this.wrapper)
    ) {
      options = this.getModuleComponents()
    }
    let component = {
      is:
        ((options.filter((o) => o.global) || [])[0] || {}).name ||
        'DruxtWrapper',
      options: options.map((o) => o.name) || [],
    }

    // Get wrapper data.
    const wrapperData = await this.getWrapperData(component.is)
    if (!this.isFetchCurrent(lang)) return

    // Build module settings.
    component.settings = wrapperData.druxt || {}
    if ((this.$options.druxt || {}).settings) {
      component.settings = this.$options.druxt.settings(
        this,
        component.settings,
      )
    }

    // Fetch resource.
    if ((this.$options.druxt || {}).fetchData) {
      try {
        await this.$options.druxt.fetchData.call(this, component.settings)
      } catch (err) {
        if (!this.isFetchCurrent(lang)) return
        return this.error(err, { component })
      }
      if (!this.isFetchCurrent(lang)) return
    }

    // Get scoped slots.
    component.slots = Object.keys(this.getScopedSlots())

    // Build wrapper component propsData.
    component = { ...component, ...this.getModulePropsData(wrapperData.props) }

    // Set component data, and the wrapper's props with it, so a fetch that ends
    // early leaves both as they were. The props are on the instance rather than
    // in data(), so they are not copied into the server rendered payload once
    // per module.
    this.wrapperProps = wrapperData.props || {}
    this.component = component
    // Read again, as a key can include what this fetch just set, such as the
    // menu's query from its settings. Nothing else has run since the check
    // above.
    if (typeof stored === 'function')
      this._druxtFetchKey = (stored.call(this, this) || {}).key
  },

  computed: {
    /**
     * The current language code is the `langcode` prop if set, otherwise the
     * route's langcode metadata.
     *
     * Used by Druxt modules to fetch the correct resource translation.
     *
     * @param {object} vm - The component ViewModel.
     * @param {string} vm.langcode - The `langcode` prop.
     * @param {object} vm.$route - The current route.
     * @return {string} The current language code.
     */
    lang: ({ langcode, $route }) => langcode || ($route.meta || {}).langcode,

    /**
     * The module's own propsData, tracked so a prop change rebuilds it.
     *
     * Reading it here registers whatever the module's `propsData()` callback
     * reads, so each module declares its own dependencies by using them.
     *
     * @type {object}
     */
    modulePropsData() {
      if (!(this.$options.druxt || {}).propsData) return null
      return {
        langcode: this.lang,
        ...this.$options.druxt.propsData.call(this, this),
      }
    },
  },

  watch: {
    // Nuxt 2's $fetch() hands back a running fetch rather than starting one,
    // and that fetch still has the old language. Wait for it to end, so the
    // fetch started here is for the new language.
    async lang(to, from) {
      if (to === from) return
      if (this._fetchPromise) await this._fetchPromise
      return this.$fetch()
    },

    // Nuxt 2 doesn't re-run fetch() when a component's own props change, so a
    // reused instance would keep the propsData its first fetch() built. Rebuild
    // it in place instead of refetching: the data is unchanged, the props are
    // not.
    modulePropsData: {
      deep: true,
      handler(to) {
        // An errored module renders DruxtDebug with its own props; leave them.
        if (
          !to ||
          this.component.is === 'DruxtDebug' ||
          !Object.keys(this.component.propsData || {}).length
        ) {
          return
        }
        if (!hasChanged(this.component.propsData, to)) {
          return
        }

        // After hydration this instance never ran fetch(), so read the resolved
        // wrapper's props instead of the ones that fetch() put on the instance.
        const resolved =
          ((this.$options.components || {})[this.component.is] || {}).options ||
          {}
        this.component = {
          ...this.component,
          ...this.getModulePropsData(this.wrapperProps || resolved.props || {}),
        }
      },
    },

    model() {
      // Whether the wrapper emitted an input is tracked apart from the value it
      // emitted, because a field clears to `undefined` and that has to stay
      // distinguishable from having emitted nothing at all.
      const hadInput = this.hasEmittedInput
      const emitted = this.emittedInput
      this.hasEmittedInput = false
      this.emittedInput = undefined

      if (this.component.props && this.component.props.value !== this.model) {
        this.component.props.value = this.model

        // Only emit 'input' if using the default 'DruxtWrapper' component, and
        // only for a value the parent has not heard yet. Skip a value the
        // parent set itself, and skip the value the wrapper just emitted: the
        // handler below sent it already, and the parent may have stored it
        // changed.
        if (
          this.component.is === 'DruxtWrapper' &&
          this.model !== this.value &&
          !(hadInput && this.model === emitted)
        ) {
          /**
           * Emitted with the new value when the wrapper component changes it,
           * so `v-model` stays in step.
           *
           * @type {*}
           */
          this.$emit('input', this.model)
        }
      }
    },

    value() {
      if (this.value !== this.model) {
        this.model = this.value
      }
    },
  },

  created() {
    // A module whose `druxt.stored` says the store has lost what it shows
    // fetches again, such as after `druxt/clearCache` on a sign-out. It
    // keeps showing what it has until the answer arrives.
    const { stored } = this.$options.druxt || {}
    if (this.$isServer || typeof stored !== 'function') return
    const read = () => stored.call(this, this) || {}

    // Called as each fetch starts. Once the fetch settles, the module fetches
    // again when the key changed, as when the module's own watcher's
    // `$fetch()` joined the running fetch, or when the fetch refused its answer
    // for a new key or language, or when a flush happened meanwhile, since the
    // store then kept nothing from that fetch, or kept another module's
    // partial copy. Failures are not retried. A fetch doesn't make a request
    // when the store has what it needs.
    this._druxtTrackFetch = () => {
      let flushed = false
      // The flush mutations of the Druxt stores start with `flush`.
      const stop =
        typeof (this.$store || {}).subscribe === 'function'
          ? this.$store.subscribe(({ type }) => {
              if (/(^|\/)flush[A-Z]/.test(type)) flushed = true
            })
          : () => {}
      const settled = () => {
        stop()
        // Without Nuxt's `$fetch` there is no way to fetch again.
        if (this._isDestroyed || typeof this.$fetch !== 'function') return
        if (
          flushed ||
          this._druxtStaleAnswer ||
          read().key !== this._druxtFetchKey
        )
          this.$fetch()
      }
      // Nuxt sets `_fetchPromise` once the fetch hook has started.
      Promise.resolve().then(() => {
        if (this._fetchPromise) this._fetchPromise.then(settled, settled)
        else settled()
      })
    }

    // A flush with no fetch running. A running fetch sees the flush itself.
    this.$watch(
      () => {
        const { key, held } = read()
        return [key, !!held]
      },
      ([key, held], [from, was]) => {
        if (key !== from || !was || held || this._fetchPromise) return
        // Without Nuxt's `$fetch` there is no way to fetch again.
        if (typeof this.$fetch === 'function') this.$fetch()
      },
    )
  },

  /** */
  methods: {
    /**
     * Says whether a fetch's answer is still for what the module shows: the
     * language the fetch started with and, for a module with `druxt.stored`,
     * the key it started with. A module sets its data from an answer only when
     * it is. Otherwise it leaves its data as it was, and a module with
     * `druxt.stored` fetches again once the fetch settles.
     *
     * @param {string} lang - The language the fetch started with.
     * @return {boolean}
     *
     * @example @lang js
     * const lang = this.lang
     * const items = await this.getItems(lang)
     * if (this.isFetchCurrent(lang)) this.items = items
     */
    isFetchCurrent(lang) {
      const { stored } = this.$options.druxt || {}
      // Called outside a fetch, such as a module's own method called directly,
      // there is no key to compare.
      const current =
        this.lang === lang &&
        (typeof stored !== 'function' ||
          this._druxtFetchKey === undefined ||
          (stored.call(this, this) || {}).key === this._druxtFetchKey)
      // A refused answer is fetched again for the module's current key once the
      // fetch settles.
      if (!current) this._druxtStaleAnswer = true
      return current
    },

    /**
     * Sets the component to render a DruxtDebug error message.
     *
     * @param {object} err - The error object.
     * @param {object} [context] - Error context; carries the wrapper component data where the failure knows it.
     */
    error(err, context = {}) {
      // Build error details.
      const { url } = err.druxt || {}
      const title =
        (err.response || {}).statusText ||
        ((((err.response || {}).data || {}).errors || [])[0] || {}).title
      const summary = (err.response || {}).status
        ? [(err.response || {}).status, title].filter((s) => s).join(': ')
        : err.message

      // Set the component to a Debug component with error details.
      this.component = {
        ...(context.component || {}),
        is: 'DruxtDebug',
        props: {
          json: {
            url,
            errors: ((err.response || {}).data || {}).errors,
          },
          summary,
        },
      }
    },

    /**
     * Get list of module wrapper components.
     *
     * @returns {Components}
     */
    getModuleComponents() {
      // Ensure that the Druxt module component has `druxt.componentOptions`.
      if (!(this.$options.druxt || {}).componentOptions) {
        return []
      }
      const options = this.$options.druxt.componentOptions.call(this, this)

      // Ensure that there available component options are returned.
      if (!(options || []).length) {
        return []
      }

      // Build list of available components.
      let components = []
      for (const set of options.filter((set) => Array.isArray(set))) {
        const variants = []

        // Add langcode suffix to all sets.
        // console.log('SET', set)
        // set.push(this.lang)

        for (const item of set.filter((o) => o)) {
          // Build array of name parts.
          const parts = variants.length ? [...variants[0].parts] : []
          parts.push(pascalCase(splitByCase(item)))

          // Convert parts into a pascalCase component name.
          const name = pascalCase([this.$options.name, ...parts])

          // Store the variant, whose parts the next item in the set builds on.
          variants.unshift({ name, parts })

          // Add langcode suffixed component option.
          if (this.lang) {
            const langcodeName = pascalCase([
              this.$options.name,
              ...parts,
              this.lang,
            ])
            components.push({
              global: !!this.$options.components[langcodeName],
              name: langcodeName,
              parts: [...parts, this.lang],
            })
          }

          // And component option.
          components.push({
            global: !!this.$options.components[name],
            name,
            parts,
          })
        }
      }

      // Filter unique components.
      const unique = components.filter(
        (
          (s) => (o) =>
            !s.has(o.name) && s.add(o.name)
        )(new Set()),
      )

      // Sort items by parts length.
      const sorted = unique.sort((a, b) => b.parts.length - a.parts.length)

      return sorted
    },

    /**
     * Get module propsData via modules `druxt.propsData()` callback.
     *
     * @example @lang js
     * {
     *   $attrs: { entity: {}, fields: {}, langcode: 'en', schema: {} },
     *   props: { value: {} },
     *   propsData: {
     *     entity: {},
     *     fields: {},
     *     langcode: 'en',
     *     schema: {},
     *     value: {},
     *   },
     * }
     *
     * @param {object} wrapperProps - Props registered by the wrapper component.
     * @return {object}
     */
    getModulePropsData(wrapperProps = {}) {
      if (!(this.$options.druxt || {}).propsData) {
        return {}
      }

      const propsData = {
        langcode: this.lang,
        ...this.$options.druxt.propsData.call(this, this),
      }

      // Props.
      const props = {}
      const propsKeys = Object.keys(wrapperProps).filter((i) =>
        Object.keys(propsData).includes(i),
      )
      for (const key of propsKeys) {
        props[key] = propsData[key]
      }

      // $attrs.
      const $attrs = { ...this.$attrs }
      delete $attrs['data-fetch-key']
      const $attrsKeys = Object.keys(propsData).filter(
        (i) => !Object.keys(wrapperProps).includes(i),
      )
      for (const key of $attrsKeys) {
        $attrs[key] = propsData[key]
      }

      return { $attrs, props, propsData }
    },

    /**
     * Gets a Druxt modules scoped slots, and if there's no default slots,
     * provides a develop mode debug default or passes through to a
     * default template.
     *
     * @return {object}
     */
    getScopedSlots() {
      const h = this.$createElement

      // Get an array of unmet required props.
      const required = Object.entries(this.$options.props)
        .filter(([k, o]) => o.required && !this[k])
        .map(([k]) => k)
      // Return debug error if any missing props are found.
      if (required.length) {
        return {
          default: () =>
            h('DruxtDebug', {
              props: {
                summary: `Missing required props: ${required.join(', ')}.`,
              },
            }),
        }
      }

      const scopedSlots =
        typeof (this.$options.druxt || {}).slots === 'function'
          ? this.$options.druxt.slots.call(this, h)
          : {}

      // Pass through default scoped slot if provided.
      if (typeof this.$scopedSlots.default === 'function') {
        scopedSlots.default = (attrs) =>
          this.$scopedSlots.default({
            ...((this.$options.druxt || {}).propsData || (() => {}))(this),
            ...attrs,
          })
      }

      // Provide debug data if Nuxt is running in dev mode.
      if (!scopedSlots.default && this.$nuxt.context.isDev) {
        if (!scopedSlots.debug) {
          const summary = 'Missing default slot'
          const description = [
            h(
              'p',
              `The "${this.$options._componentTag}" component does not provide a default slot.`,
            ),
            h(
              'p',
              'Create a Druxt theme component to render the data as required.',
            ),
          ]
          scopedSlots.debug = () =>
            h('DruxtDebug', { props: { summary } }, [
              h('div', description),
              this.component.is === 'DruxtWrapper' &&
                !!this.component.options.length &&
                h('DruxtDevelTemplate', {
                  props: { options: this.component.options },
                }),
              h('details', [
                h('summary', 'Data'),
                h('pre', [
                  h('code', [
                    JSON.stringify(this.component.propsData, null, '  '),
                  ]),
                ]),
              ]),
            ])
        }
        scopedSlots.default = scopedSlots.debug
      }

      return scopedSlots
    },

    /**
     * Get wrapper component data.
     *
     * @param {string} component - The wrapper component name.
     *
     * @return {WrapperData}
     */
    async getWrapperData(component) {
      let wrapperData = { druxt: {}, props: {} }
      if (!this.$options.components[component]) {
        return wrapperData
      }

      // Get data from resolved component.
      if (this.$options.components[component].options) {
        wrapperData = this.$options.components[component].options
      }

      // Get data from unresolved component.
      else if (
        typeof this.$options.components[component] === 'function' &&
        this._init
      ) {
        wrapperData =
          (await this.$options.components[component].call(this)) || {}
      }

      const options = Vue.util.mergeOptions({}, wrapperData)
      return {
        druxt: options.druxt || {},
        props: options.props || {},
      }
    },
  },

  render(h) {
    const self = this

    const wrapperData = {
      class: (this.wrapper || {}).class || undefined,
      style: (this.wrapper || {}).style || undefined,
      props: (this.wrapper || {}).propsData || undefined,
    }

    // Return only wrapper if fetch state is still pending and no earlier fetch
    // has resolved component options or slots.
    if (
      this.$fetchState.pending &&
      !(this.component.options || []).length &&
      !(this.component.slots || []).length
    ) {
      return h((this.wrapper || {}).component || 'div', wrapperData)
    }

    // Prepare attributes.
    const attrs = { ...this.component.$attrs, ...this.$attrs }
    delete attrs['data-fetch-key']

    // Unwrap default template based component if required.
    if (
      (this.$scopedSlots.default && !this.wrapper) ||
      this.wrapper === false
    ) {
      this.component.is = 'DruxtWrapper'
    }

    // Return component.
    return h((this.wrapper || {}).component || 'div', wrapperData, [
      h(this.component.is, {
        attrs,
        on: {
          input(value) {
            self.hasEmittedInput = true
            self.emittedInput = value
            self.model = value
            self.$emit('input', value)
          },
        },
        props: this.component.props,
        ref: 'component',
        scopedSlots: this.getScopedSlots(),
      }),
    ])
  },
}

/**
 * The list of candidate Wrapper components, with naming parts and global
 * registration state.
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @typedef {object[]} Components
 * @property {boolean} global - Component global registration state.
 * @property {string} name - The component name.
 * @property {string[]} parts - The component naming parts.
 *
 * @example @lang js
 * [{
 *   global: true,
 *   name: 'DruxtEntityNodeArticleDefault',
 *   parts: ['NodeArticle', 'Default'],
 * }]
 */

/* eslint-disable jsdoc/valid-types --
   the property is Vue's `is`; the namepath parser rejects that word in any
   spelling */
/**
 * The wrapper component and propsData to be rendered.
 *
 * @typedef {object} ComponentData
 * @property {object} $attrs - propsData not registered by the wrapper component.
 * @property {string} is=DruxtWrapper - The wrapper component name.
 * @property {string[]} options - The wrapper component options.
 * @property {object} props - propsData registered by the wrapper component.
 * @property {object} propsData - The component propsData object.
 * @property {object} settings - Druxt settings object provided by the wrapper component.
 *
 * @example @lang js
 * {
 *   $attrs: { entity: {}, fields: {}, schema: {} },
 *   is: 'DruxtEntityNodeArticleDefault',
 *   options: [
 *     'DruxtEntityNodeArticleDefault',
 *     'DruxtEntityDefault',
 *   ],
 *   props: { value: {} },
 *   propsData: {
 *     entity: {},
 *     fields: {},
 *     schema: {},
 *     value: {},
 *   },
 *   settings: { query: {} },
 * }
 */
/* eslint-enable jsdoc/valid-types */

/**
 * Druxt settings and registered props retrieved from the wrapper component.
 *
 * @typedef {object} WrapperData
 * @property {object} druxt - Druxt settings object for use by Druxt module.
 * @property {object} props - Registered props oject.
 *
 * @example @lang js
 * {
 *   druxt: { query: { fields: ['path', 'title'] } },
 *   props: {
 *     value: {
 *       type: Object,
 *       default: () => ({}),
 *     }
 *   }
 * }
 */
</script>
