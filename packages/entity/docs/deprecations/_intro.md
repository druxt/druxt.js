## The default DruxtField components

The default DruxtField components were deprecated in version `0.16.0` and are removed in `2.0.0`.

They are no longer imported by default (`entity.components.fields`
defaults to `false`), so a current site carries
no deprecated field components unless it opts back in:

```js
module.exports = {
  druxt: {
    entity: {
      components: {
        fields: true, // Temporary, while migrating away from the defaults.
      },
    },
  },
};
```

### What replaces them

Field rendering is intended to be handled by **your own theme components**,
resolved per field via the
[component suggestion system](/explanation/component-resolution):

1. **Field wrapper components**: DruxtField generates candidates from the
   field's formatter and field name, most specific first, e.g. for a
   `text_default` formatter on `field_body`:

   ```text
   DruxtFieldTextDefaultFieldBody   (formatter + field name)
   DruxtFieldTextDefault            (formatter only, same name as the deprecated default)
   ```

   Create the file, and auto-discovery does the rest:
   `components/druxt/field/TextDefault.vue` (all fields with that formatter)
   or `components/druxt/field/text-default/FieldBody.vue` (one field). The
   wrapper receives `value`, `schema` (including formatter `settings`),
   `relationship` and `errors` as props:

   ```vue
   <!-- components/druxt/field/TextDefault.vue -->
   <template>
     <div>
       <!-- eslint-disable-next-line vue/no-v-html -->
       <div v-for="(item, key) of items" :key="key" v-html="item.processed" />
     </div>
   </template>

   <script>
   export default {
     props: {
       value: { type: [Array, Object], default: undefined },
       schema: { type: Object, default: undefined },
     },
     computed: {
       // A field with several values arrives as an array, one value as an object.
       items: ({ value }) => (Array.isArray(value) ? value : [value]).filter((item) => item),
     },
   };
   </script>
   ```

   For a relationship field, such as an image, `value` is the JSON:API
   relationship data (`{ data: { type, id, meta } }`) and not the file. Load
   each item with `DruxtEntity`, or read it from the store, before rendering
   it.

2. **Slot rendering**: render the entity yourself and place fields
   directly, as covered in the [theming guide](/how-to/theming):

   ```vue
   <DruxtEntity type="node--article" :uuid="uuid">
     <template #default="{ entity }">
       <article>
         <h1>{{ entity.attributes.title }}</h1>
       </article>
     </template>
   </DruxtEntity>
   ```

3. **Keep the defaults for now**: the deprecated components still render,
   since deprecation just marks them for future removal. Tree-shake them
   only when your own components cover the fields in use.

The [custom module tutorial](/tutorials/first-custom-module) covers the
suggestion-system mechanics from scratch.
