import 'regenerator-runtime/runtime'
import axios from 'axios'
import mockAxios from 'jest-mock-axios'
import { mount, createLocalVue } from '@vue/test-utils'
import VueRouter from 'vue-router'
import Vuex from 'vuex'

// import { DruxtDebug } from '../../../druxt/src/components/DruxtDebug.vue'
import { DruxtRouter, DruxtRouterStore } from '../../src'
import DruxtRouterComponent from '../../src/components/DruxtRouter.vue'
import { baseUrl } from '../../../test-utils/src'

jest.mock('axios')

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(VueRouter)
localVue.use(Vuex)

const stubs = ['DruxtDebug', 'DruxtEntity']

let store
const mocks = {
  $druxt: {
    settings: {
      router: {},
    },
  },
  $fetchState: {
    pending: true,
  },
  $nuxt: {
    context: {
      isDev: false,
    },
  },
  $redirect: jest.fn(),
  app: {
    context: {
      error: jest.fn(),
    },
  },
}

const mountComponent = (propsData, fullPath, options = {}) => {
  const router = new VueRouter()
  if (fullPath) {
    router.push({ path: fullPath })
  }
  return mount(DruxtRouterComponent, {
    localVue,
    mocks,
    propsData,
    router,
    store,
    stubs,
    ...options,
  })
}

describe('DruxtRouterComponent', () => {
  beforeEach(() => {
    // Setup vuex store.
    store = new Vuex.Store()

    DruxtRouterStore({ store })
    store.$druxtRouter = () => new DruxtRouter(baseUrl, { axios })
    mockAxios.reset()
  })

  test('Middleware - Homepage', async () => {
    // Mount component.
    const wrapper = mountComponent({}, '/')
    await DruxtRouterComponent.middleware({
      $druxt: wrapper.vm.$druxt,
      store: wrapper.vm.$store,
      route: wrapper.vm.$route,
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(mockAxios.get).toHaveBeenNthCalledWith(
      1,
      '/router/translate-path?path=/',
      expect.any(Object),
    )

    wrapper.vm.head = DruxtRouterComponent.head

    expect(wrapper.vm.title).toBe('Home')

    expect(wrapper.vm.head()).toStrictEqual({
      title: expect.any(String),
      link: [
        {
          hid: 'canonical',
          href: `${baseUrl}/en/node`,
          rel: 'canonical',
        },
      ],
    })

    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtRouterViewFront',
      'DruxtRouterView',
      'DruxtRouterDefault',
    ])

    expect(wrapper.vm.route).toHaveProperty('type')
    expect(wrapper.vm.route).toHaveProperty('label')
    expect(wrapper.vm.route).toHaveProperty('canonical')
    expect(wrapper.vm.route).toHaveProperty('isHomePath', true)
    expect(wrapper.vm.route).toHaveProperty('redirect', false)
  })

  test('Middleware - Page', async () => {
    // Mount component.
    const wrapper = mountComponent({}, '/node/1')
    const redirect = jest.fn()
    await DruxtRouterComponent.middleware({
      $druxt: wrapper.vm.$druxt,
      store: wrapper.vm.$store,
      redirect,
      route: wrapper.vm.$route,
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtRouterEntityNotFront',
      'DruxtRouterEntity',
      'DruxtRouterDefault',
    ])
  })

  test('Middleware - Redirect', async () => {
    // Mount component.
    const wrapper = mountComponent({}, '/en/node')
    const redirect = jest.fn()
    await DruxtRouterComponent.middleware({
      $druxt: wrapper.vm.$druxt,
      store: wrapper.vm.$store,
      redirect,
      route: wrapper.vm.$route,
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // The front page comes back with its langcode, as Decoupled Router 2.1.0
    // answers it (#3111456), and the request was for /en/node. The unit
    // test in packages/router/test/router.test.js pins that case: anything but
    // the home path itself redirects to the prefixed home path.
    expect(redirect).toBeCalledWith('/en')
  })

  describe('Middleware - Redirect status', () => {
    // Decoupled Router reports a redirect saved in Drupal with the status it
    // was saved with, as a string.
    const middleware = (result) => {
      const redirect = jest.fn()
      const store = { dispatch: jest.fn().mockResolvedValue(result) }
      return DruxtRouterComponent.middleware({
        $druxt: mocks.$druxt,
        redirect,
        route: { fullPath: '/old' },
        store,
      }).then(() => redirect)
    }
    const saved = (status) => ({
      redirect: '/new',
      route: { redirect: [{ from: '/old', to: '/new', status }] },
    })

    test.each(['301', '302', '303', '307', '308'])(
      'sends a saved %s with its status',
      async (status) => {
        expect(await middleware(saved(status))).toHaveBeenCalledWith(
          Number(status),
          '/new',
        )
      },
    )

    test('sends a saved redirect without a redirect status as a 302', async () => {
      expect(await middleware(saved('200'))).toHaveBeenCalledWith('/new')
      expect(await middleware(saved(undefined))).toHaveBeenCalledWith('/new')
    })

    test("keeps the router's own redirects as they were", async () => {
      // The path is an alias spelling of the canonical path; nothing is saved.
      expect(
        await middleware({ redirect: '/canonical', route: { redirect: [] } }),
      ).toHaveBeenCalledWith('/canonical')
    })
  })

  test('Middleware - Error', async () => {
    // Mount component.
    const wrapper = mountComponent({}, '/error')
    const error = jest.fn()
    await DruxtRouterComponent.middleware({
      $druxt: wrapper.vm.$druxt,
      error,
      store: wrapper.vm.$store,
      route: wrapper.vm.$route,
    })

    // Route errors are passed to the Nuxt error function.
    expect(error).toHaveBeenCalledWith({
      message: 'Unable to resolve path /error.',
      statusCode: 404,
    })
  })

  test('Middleware - Disabled', async () => {
    // Disable middleware.
    mocks.$druxt.settings.router.middleware = false

    // Mount component.
    const wrapper = mountComponent({}, '/en/node')
    const redirect = jest.fn()
    await DruxtRouterComponent.middleware({
      $druxt: wrapper.vm.$druxt,
      store: wrapper.vm.$store,
      redirect,
      route: wrapper.vm.$route,
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Assert redirect wasn't invoked.
    expect(redirect).not.toBeCalledWith('/')
  })

  test('Empty', () => {
    // Mount component.
    const wrapper = mountComponent({}, undefined)

    expect(wrapper.vm.entity).toBe(undefined)
    expect(wrapper.vm.props).toBe(false)
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([])
  })

  test('Slots', async () => {
    mocks.$nuxt.context.isDev = true

    // Mock wrapper component.
    const DruxtRouterError = {
      name: 'DruxtRouterError',
      render(h) {
        return h('div', [this.$scopedSlots.default()])
      },
    }

    // Simulate error.
    const wrapper = mountComponent({}, '/error', {
      components: { DruxtRouterError },
    })
    wrapper.vm.$fetch = wrapper.vm.$options.fetch
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Assert markup is a match for snapshot.
    expect(wrapper.html()).toMatchSnapshot()
    expect(wrapper.vm.component.slots.length).toBe(1)

    // Build mocked slots.
    const mock = {
      ...wrapper.vm,
      $createElement: jest.fn(),
    }
    const mockedSlots = wrapper.vm.$options.druxt.slots.call(
      mock,
      mock.$createElement,
    )

    // Assert default slot.
    mockedSlots.default()
    expect(mock.$createElement).toBeCalledWith('h1', ['Error 404'])
    expect(mock.$createElement).toBeCalledWith('p', [
      'Unable to resolve path /error.',
    ])
  })

  test('Slots - no model', () => {
    // A router without a route yet returns an empty slots object instead of throwing.
    const mock = { model: undefined, $createElement: jest.fn() }
    const slots = DruxtRouterComponent.druxt.slots.call(
      mock,
      mock.$createElement,
    )

    expect(slots).toStrictEqual({})
  })

  test('Metatags', () => {
    const mock = {
      route: { canonical: undefined },
      metatags: [
        {
          name: 'test',
        },
      ],
    }
    expect(DruxtRouterComponent.head.call(mock)).toStrictEqual({
      link: [
        {
          hid: 'canonical',
          href: undefined,
          rel: 'canonical',
        },
      ],
      meta: [
        {
          name: 'test',
        },
      ],
      title: undefined,
    })
  })

  test('Fetch - Route', async () => {
    const wrapper = mountComponent({}, '/')
    wrapper.vm.$fetch = wrapper.vm.$options.fetch
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(mockAxios.get).toHaveBeenNthCalledWith(
      1,
      '/router/translate-path?path=/',
      expect.any(Object),
    )

    // Assert that homepage route resoles correctly.
    wrapper.vm.head = DruxtRouterComponent.head
    expect(wrapper.vm.title).toBe('Home')
    expect(wrapper.vm.head()).toStrictEqual({
      title: expect.any(String),
      link: [
        {
          hid: 'canonical',
          href: `${baseUrl}/en/node`,
          rel: 'canonical',
        },
      ],
    })
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtRouterViewFront',
      'DruxtRouterView',
      'DruxtRouterDefault',
    ])
    expect(wrapper.vm.route).toHaveProperty('type')
    expect(wrapper.vm.route).toHaveProperty('label')
    expect(wrapper.vm.route).toHaveProperty('canonical')
    expect(wrapper.vm.route).toHaveProperty('isHomePath', true)
    expect(wrapper.vm.route).toHaveProperty('redirect', false)
  })

  test('Fetch - Prop', async () => {
    const wrapper = mountComponent({ path: '/' })
    wrapper.vm.$fetch = wrapper.vm.$options.fetch
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(mockAxios.get).toHaveBeenNthCalledWith(
      1,
      '/router/translate-path?path=/',
      expect.any(Object),
    )
    expect(wrapper.vm.path).toBe('/')
    expect(wrapper.vm.route.resolvedPath).toBe('/en/node')

    // Change path.
    await wrapper.setProps({ path: '/node/1' })
    // Wait for the fetch the new path starts to settle, rather than a count of
    // ticks that changes with the number of watchers the module has.
    await new Promise((resolve) => setTimeout(resolve))
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      '/router/translate-path?path=/node/1',
      expect.any(Object),
    )
    expect(wrapper.vm.path).toBe('/node/1')
    expect(wrapper.vm.route.resolvedPath).toBe(
      '/en/recipes/deep-mediterranean-quiche',
    )
  })

  test('Watch - $route', async () => {
    // Setup component.
    const wrapper = mountComponent({}, '/')
    wrapper.vm.$fetch = wrapper.vm.$options.fetch
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Assert default state.
    expect(mockAxios.get).toHaveBeenNthCalledWith(
      1,
      '/router/translate-path?path=/',
      expect.any(Object),
    )

    // Change to mock route.
    wrapper.vm.$store.state.druxtRouter.routes['/test'] = { test: true }
    wrapper.vm.$router.push('/test')

    // Assert the route has been updated.
    await localVue.nextTick()
    expect(wrapper.vm.$store.state.druxtRouter.route).toStrictEqual({
      test: true,
    })
  })

  describe('asyncData - Route errors when middleware is off', () => {
    const mountWithErrorMocks = ({
      middleware = false,
      propsData = {},
      fullPath = '/error',
      contextError = jest.fn(),
    } = {}) => {
      const customMocks = {
        $druxt: {
          settings: {
            router: { middleware },
          },
        },
        $fetchState: {
          pending: true,
        },
        $nuxt: {
          context: {
            isDev: false,
            error: contextError,
          },
        },
        $redirect: jest.fn(),
      }
      const wrapper = mountComponent(propsData, fullPath, {
        mocks: customMocks,
      })
      wrapper.vm.$fetch = wrapper.vm.$options.fetch
      return { wrapper, contextError }
    }

    test('reports a 404 route error to Nuxt', async () => {
      const { wrapper } = mountWithErrorMocks()
      const error = jest.fn()
      const result = await DruxtRouterComponent.asyncData({
        $druxt: wrapper.vm.$druxt,
        error,
        route: wrapper.vm.$route,
        store: wrapper.vm.$store,
      })

      expect(result).toStrictEqual({})
      expect(error).toHaveBeenCalledTimes(1)
      expect(error).toHaveBeenCalledWith({
        message: 'Unable to resolve path /error.',
        statusCode: 404,
      })
    })

    test('reports a 403 route error to Nuxt', async () => {
      store.$druxtRouter = () => ({
        getRoute: jest.fn().mockRejectedValue({
          message: 'Forbidden',
          response: { status: 403, data: { message: 'Access denied.' } },
        }),
      })

      const { wrapper } = mountWithErrorMocks({
        fullPath: '/private',
      })
      const error = jest.fn()
      const result = await DruxtRouterComponent.asyncData({
        $druxt: wrapper.vm.$druxt,
        error,
        route: wrapper.vm.$route,
        store: wrapper.vm.$store,
      })

      expect(result).toStrictEqual({})
      expect(error).toHaveBeenCalledTimes(1)
      expect(error).toHaveBeenCalledWith({
        message: 'Access denied.',
        statusCode: 403,
      })
    })

    test('does not report a route error when the middleware is enabled', async () => {
      const { wrapper } = mountWithErrorMocks({
        middleware: true,
      })
      const error = jest.fn()
      const result = await DruxtRouterComponent.asyncData({
        $druxt: wrapper.vm.$druxt,
        error,
        route: wrapper.vm.$route,
        store: wrapper.vm.$store,
      })

      expect(result).toStrictEqual({})
      expect(error).not.toHaveBeenCalled()
      expect(mockAxios.get).not.toHaveBeenCalled()
    })

    test('does not report an error on a resolved path and reuses the cached route in fetch', async () => {
      const { wrapper } = mountWithErrorMocks({
        fullPath: '/',
      })
      const error = jest.fn()
      const result = await DruxtRouterComponent.asyncData({
        $druxt: wrapper.vm.$druxt,
        error,
        route: wrapper.vm.$route,
        store: wrapper.vm.$store,
      })
      await wrapper.vm.$options.fetch.call(wrapper.vm)

      expect(result).toStrictEqual({})
      expect(error).not.toHaveBeenCalled()
      expect(mockAxios.get).toHaveBeenCalledTimes(1)
      expect(wrapper.vm.$store.state.druxtRouter.route).toBe(wrapper.vm.model)
    })

    test('does not report a route error for a pathless router embedded in a page', async () => {
      const { wrapper, contextError } = mountWithErrorMocks({
        fullPath: '/error',
      })
      // Embedded components only run fetch, not page-level asyncData.
      await wrapper.vm.$options.fetch.call(wrapper.vm)

      expect(contextError).not.toHaveBeenCalled()
      expect(wrapper.vm.model.error).toStrictEqual({
        message: 'Unable to resolve path /error.',
        statusCode: 404,
      })
    })

    test('does not report a route error for an embedded path prop', async () => {
      const { wrapper, contextError } = mountWithErrorMocks({
        propsData: { path: '/error' },
        fullPath: '/',
      })
      await wrapper.vm.$options.fetch.call(wrapper.vm)

      expect(contextError).not.toHaveBeenCalled()
    })

    test('does not report a route error when an embedded path prop matches the active Vue route', async () => {
      const { wrapper, contextError } = mountWithErrorMocks({
        propsData: { path: '/error' },
        fullPath: '/error',
      })
      await wrapper.vm.$options.fetch.call(wrapper.vm)

      expect(contextError).not.toHaveBeenCalled()
      expect(wrapper.vm.model.error).toStrictEqual({
        message: 'Unable to resolve path /error.',
        statusCode: 404,
      })
      expect(wrapper.vm.$store.state.druxtRouter.route).toStrictEqual(
        wrapper.vm.model,
      )
    })
  })
})
