/** Whether this server is the one a build prerenders its pages with. Nitro writes the answer into the bundle. */
export const isPrerender = (): boolean => !!import.meta.prerender
