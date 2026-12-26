/**
 * Tells whether a redirect target leaves this site.
 *
 * It does when it has a scheme, or when it is protocol-relative. Decoupled Router gives a Redirect module entry to
 * another host as its absolute URL.
 *
 * @param to - The redirect target.
 */
export const isExternal = (to: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(to) || to.startsWith('//')
