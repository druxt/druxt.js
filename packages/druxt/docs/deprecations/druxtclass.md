`DruxtClass` was an internal building block from before `DruxtModule` became the shared base component. It is marked
`@private` and has no generated API page.

If you extended it directly, extend [`DruxtModule`](/api/packages/druxt/components/DruxtModule) instead: it provides
the component suggestion system, the wrapper contract, and the `propsData` and `slots` callbacks described in
[Component resolution](/explanation/component-resolution).
