import { defineComponent, h } from 'vue'
import DruxtRouter from '../components/DruxtRouter'

// The wildcard route's page. It takes the place of 1.x's generated `components/druxt-router.js`.
export default defineComponent({
  name: 'DruxtRouterPage',
  setup: () => () => h(DruxtRouter),
})
