---
'@druxt/core': patch
---

fix(#980): a save through the proxy refreshes the server cache on a site whose `druxt.endpoint` has a character a URL encodes.

With an endpoint such as `/français`, a cached listing kept its old content after an editor's save, until it expired.
