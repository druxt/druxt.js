---
'@druxt/entity': patch
---

fix(#982): a page that renders one entity twice in the `full` view mode has one `<h1>`.

Both copies rendered the title, because the page took them for one owner. Now the first has it, and the other renders its fields alone.
