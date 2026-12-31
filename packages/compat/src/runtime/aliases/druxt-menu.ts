/** The exports of 1.x's `druxt-menu` package, as 2.x provides them. */
import { DruxtMenuComponent } from '@druxt/menu/runtime'
import { registeredAlias } from '../component'

export { useDruxtMenuStore as DruxtMenuStore } from '@druxt/menu/runtime'
export { DruxtMenuMixin } from '../mixins/menu'
export const DruxtMenu = registeredAlias('DruxtMenu', DruxtMenuComponent)
