---
'@druxt/router': patch
---

fix(#982): a static site served under an `app.baseURL`, such as `/app/`, follows its redirect pages on client navigation.

The target from the prerender manifest had the base URL, and Vue Router added it again, as in `/app/app/en/about`. A page the build reached by a link is also found now, where it answered 404.
