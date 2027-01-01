---
'@druxt/core': patch
---

fix(#980): modules on the page twice with the same inputs both show the newest read, also when one leaves the page or an older read ends last.

After a cache clear, a module that left the page during its read could leave the other one with its old content, or with an error. A first read that ended after a refresh, or the older of two reads after a cache clear, put the content before the newest back.
