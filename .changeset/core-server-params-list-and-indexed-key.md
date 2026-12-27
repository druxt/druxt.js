---
'@druxt/core': patch
---

fix(#980): `getDrupalJsonApiParams()` joins an indexed key, such as `include[2]`, to a list of the same name.

`{ include: ['a', 'b'], 'include[2]': 'c' }` reads as `a,b,c`, in either order. One of the two replaced the other before.
