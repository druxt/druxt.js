---
'@druxt/devtools': minor
---

feat(#980): the element keeps a list's scroll position as events arrive, and starts each source it is connected to with that source's actions idle.

The function `registerAction()` returns withdraws its own registration only, so an action registered again under the same id stays. The console's grouped summary prints again when a quiet error's status or detail changes.
