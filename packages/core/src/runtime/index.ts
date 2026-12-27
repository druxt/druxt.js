// @druxt/core/runtime: what a Druxt module is built from.

// The module composable, its context, and the props and events every module shares.
export { useDruxtModule } from './useDruxtModule'
export type { DruxtModuleContract, DruxtModulePayload, DruxtModuleRun } from './useDruxtModule'
export { DRUXT_MODULE, DRUXT_QUIET, useDruxtModuleContext } from './context'
export type { DruxtModuleContext } from './context'
export { druxtModuleEmits, druxtModuleProps } from './props'
export type { DruxtModuleProps, WrapperOption } from './props'

// The wrapper candidates a module's name and options give.
export { getModuleComponents } from './candidates'
export type { ComponentCandidate } from './candidates'

// The development tools.
export { useDruxtDevtools } from './devel/api'
export type { DruxtDevtoolsAction, DruxtDevtoolsApi, DruxtDevtoolsBlock, DruxtDevtoolsSectionHandle } from './devel/api'

// What the default output is rendered with: classes, anchors, file URLs and links.
export { defineDruxtClasses, useDruxtClasses } from './classes'
export { useDruxtAnchors } from './anchors'
export { useDruxtFileUrl, useDruxtSiteLink } from './files'
export { druxtLink } from './link'

// The page's title and the site's languages.
export { DRUXT_PAGE_TITLE_STATE, useDruxtPageTitle } from './page'
export type { DruxtPageTitle } from './page'
export { DRUXT_LANGUAGES_STATE, useDruxtLanguages, useDruxtPageLangcode } from './languages'
export type { DruxtSiteLanguage, UseDruxtLanguages } from './languages'

// Sign-in, on a site with `druxt.auth`, where the build auto-imports `useDruxtAuth()`. A site's own callback page
// finishes a sign-in with its `handleCallback()`.
export { DRUXT_AUTH_CALLBACK_REFUSED, DRUXT_AUTH_SIGNED_IN, DRUXT_AUTH_SIGN_IN_REFUSED, useDruxtAuth } from './auth'
export type { DruxtAuthComposable } from './auth'
