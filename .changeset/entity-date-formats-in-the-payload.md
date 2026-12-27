---
'@druxt/entity': patch
---

fix(#982): a server render puts only each date format's name and pattern in the page's payload.

With the build credentials set, the payload had every attribute the build read of a format, such as its label and its dependencies. Only what the formatters read is kept now, as `/api/_druxt/date-formats/<prefix>` already answered.
