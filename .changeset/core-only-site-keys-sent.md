---
'@druxt/core': minor
---

feat(#980): only the `site` keys are sent to the browser, and the document stays on the server.

A module with another source hands its settings to `storeDrupalSettings()` or `setDrupalSettings()`, and the config takes precedence over all of them. Overlapping `storeDrupalSettings()` calls for one connection write one after another within a server process, so a call per tier keeps both tiers. A fetcher module specifies the Consumer it reads for in an option of its own. Core's own read takes `druxt.decoupledSettings.consumerId`, and without it the connection's Consumer.
