---
'@druxt/core': patch
---

fix(#980): `getDrupalJsonApiParams()` joins an indexed key, such as `include[2]`, to a list of the same name.

`{ include: ['a', 'b'], 'include[2]': 'c' }` reads as `a,b,c`, in either order. One of the two replaced the other before.

A flat key that holds an object joins the branch another flat key made. `{ 'filter[c][condition][path]': 'status', 'filter[c]': { condition: { value: '1' } } }` has the path and the value, in either order. The path was lost before, and the store kept one collection for queries that differ by it.
