---
'druxt-views': patch
---

fix(#1154): a pager or sorts wrapper component gets the `route` setting as a prop.

A wrapper renders links when `route` is `true`, and sets the value itself when it is `false`:

```vue
<NuxtLink
  v-if="route"
  :to="{ query: { ...$route.query, sort: sort.id } }"
>{{ sort.expose.label }}</NuxtLink>
<button v-else type="button" @click="model = sort.id">{{ sort.expose.label }}</button>
```

`DruxtViewsPager` and `DruxtViewsSorts` used without a `DruxtView` also take their value from the URL a link opens, and emit `input`.
