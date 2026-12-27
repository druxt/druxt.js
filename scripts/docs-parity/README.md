# API documentation parity

Measures the 2.x API documentation against 1.x's, so the port gains and does
not silently lose anything a reader had.

The 1.x side is the API reference druxt-docgen generated, as druxtjs.org's
`llms-full.txt` carried it, pinned in `baseline/llms-full-1x.txt`. The 2.x side
is read from the TypeScript and Vue sources. Both become the same inventory:
each documented symbol and member, named as docgen named them
(`DruxtEntity.props.mode`, `DruxtClient.getResource`), with whether it has a
description, its described parameters and its examples.

```sh
yarn docs:parity                      # the summary
yarn docs:parity --out report.md      # the full report
yarn docs:parity --gaps core,router   # what to fix in those packages
yarn docs:parity --strict             # fails on any loss
```

## What the 2.x side reads

- A class, as `DruxtClient.getResource` for each method and accessor.
- A function or composable, as `useDruxtRouterEntity` with its `@param` tags.
- A props object, as `druxtRouterProps.route` for each key, described by the
  key's JSDoc.
- A component, as `DruxtRouter.props.path`. A props object spread into its
  props, `...druxtModuleProps`, gives its keys, followed by name within the
  package or into the `@druxt/<package>` it is imported from.
- The contract a component passes to `useDruxtModule(props, contract)` in
  `setup`, as `DruxtRouter.druxt.fetchConfig` for each hook: 1.x's `druxt: {}`.
- A Pinia store, as `useDruxtRouterStore.actions.getRoute`, `.getters.<name>`
  and `.state`.
- Interfaces and types, as `DruxtModuleContext.lang` for each member.

## Decisions

A 1.x entry is kept, lost, or listed in `decisions.json`:

- `renamed`: its 2.x name, such as a Vuex payload typedef that is now a Pinia
  action's `payload` parameter, or a mixin that is now a props object and a
  composable. A target is in the entry's own package unless it names another,
  `core:useDruxtModule`. A list of targets is kept when every one exists.
  `*.props.value` renames that member on every owner, to `*.<member>` on the
  same owner or to a named target. A wildcard with a named target matches
  every owner, so a member 1.x inherited from DruxtModule is listed per owner
  instead: an owner's own member of the same name is another symbol.
- `removed`: gone on purpose, with the reason. `Owner.*` stands for the
  members of one owner, such as a removed component's props.
- `pending`: not ported, and not yet decided. Reported apart, and still a
  loss for `--strict`. `Owner.*` stands for the members of one owner, and
  `*.<member>` for that member on every owner.
- `notPorted`: the package directories not yet on 2.x. Their 1.x entries are
  reported apart, neither kept nor lost, and `--strict` ignores them. A
  package leaves this list in its port, with its entries decided.

An entry is matched within its own package: the same name in another package
is another symbol. A member 1.x repeated on every component that inherited
it, such as DruxtModule's, is counted once, on the package that now defines
it. A kept entry can still lose its description, parameter descriptions (for
the parameters 2.x still has) or examples, and each is counted.
