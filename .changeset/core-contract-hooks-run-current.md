---
'@druxt/core': minor
---

feat(#980): a contract's `fetchConfig` and `fetchData` are given their run as the last argument. `run.current()` tells a hook, after an `await`, whether its run is still the newest for the inputs and the language the module has, as 1.x's `isFetchCurrent()` did.

A hook that sets the module's `state` refs without that check no longer leaves an older answer on the page. Once an overtaken run ends, core puts the module's `state` back from the current run's result and runs `restore()`. A ref outside `state` is put back only by `restore()`.

A module with no `key` and no `watch` reads again when its language changes during a read. Its data key now includes the language.
