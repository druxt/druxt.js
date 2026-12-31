/**
 * A path on this site, or the front page for anything else.
 *
 * Anything else includes another site's URL, which a `redirect` query could name. Nuxt refuses to reload on another
 * host. The visitor is signed in by then, and would see the sign-in fail.
 *
 * Two slashes name another host, and so do two with only white space between them. A browser drops a tab or a line
 * break from a URL, and Nuxt reads any white space there as none.
 *
 * @param path - Where to go.
 *
 * @example @lang ts
 * sitePath('/account?tab=edits') // '/account?tab=edits'
 * sitePath('//elsewhere.example') // '/'
 * sitePath('/\t/elsewhere.example') // '/'
 */
export const sitePath = (path: string): string => (/^\/(?!\s*[/\\])/.test(path) ? path : '/')
