---
'@druxt/core': minor
---

feat(#980): a contract's `fetchConfig` and `fetchData` are given their run as the last argument. `run.current()` tells a hook, after an `await`, whether its run is still the newest for the inputs and the language the module has, as 1.x's `isFetchCurrent()` did.

Make that check before a hook sets a ref after an `await`. For a hook without it, core puts the module's `state` back from the current run's result, and runs `restore()`, once the overtaken run ends. It can't do so while the current run is still reading, so an older answer can stay. Only `restore()` puts back `ctx.model`, or a ref outside `state`.

A module with no `key` and no `watch` reads again when its language changes during a read. Its data key now includes the language.
