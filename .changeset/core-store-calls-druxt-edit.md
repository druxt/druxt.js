---
'@druxt/core': minor
---

feat(#980): the store calls the `druxt:edit:start`, `druxt:edit:save` and `druxt:edit:cancel` app hooks.

A save that a destination staged elsewhere is `ok` with `status: 'staged'`, and one its `canSave()` refused is not `ok`, with `reason: 'refused'`, in the hook and from `save()` alike. `findDraft()` and `anchorOf()` take an element's anchors to its draft. `useDruxtEditing()` answers `denied`, `unknown` or `allowed` for the session, `druxt.editing` turns editing off or names the default destination, and `DruxtEditControls` is where an editing module renders its controls.

A draft closed while its destination's `canSave()` decides, as a sign-out closes it, isn't sent when the answer is yes. The save answers `skipped: 'missing'`.
