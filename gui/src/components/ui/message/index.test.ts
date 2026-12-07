import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UIMessageProvider, { useMessageEvents } from './UIMessageProvider.vue'
import { useMessage } from './index'
import { provideRootContainer } from '../utils'

async function flushMessage() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('ui message api regression', () => {
  const wrappers: ReturnType<typeof mount>[] = []

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
    vi.restoreAllMocks()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  function mountMessageHarness(rootElement = document.body) {
    const received: Array<{ type: 'info' | 'success' | 'warning' | 'error'; content: string }> = []
    let messageApi!: ReturnType<typeof useMessage>

    const RootContainerProvider = defineComponent({
      setup(_, { slots }) {
        const rootContainer = ref(rootElement)
        provideRootContainer(rootContainer)

        return () => slots.default?.()
      }
    })

    const Harness = defineComponent({
      setup() {
        messageApi = useMessage()
        const messageEvents = useMessageEvents()
        messageEvents.on('message', (event) => {
          received.push(event)
        })
        return () => h('div', { 'data-test-id': 'message-harness' })
      }
    })

    const wrapper = mount(
      defineComponent({
        setup() {
          return () =>
            h(RootContainerProvider, null, {
              default: () =>
                h(UIMessageProvider, null, {
                  default: () => h(Harness)
                })
            })
        }
      }),
      {
        attachTo: document.body
      }
    )
    wrappers.push(wrapper)

    return {
      wrapper,
      messageApi,
      received
    }
  }

  it('throws when useMessageEvents is called outside UIMessageProvider', () => {
    const BrokenHarness = defineComponent({
      setup() {
        useMessageEvents()
        return () => h('div')
      }
    })

    expect(() => mount(BrokenHarness)).toThrow('useMessageEvents should be called inside of UIMessageProvider')
  })

  it('throws when useMessage is called outside UIMessageProvider', () => {
    const BrokenHarness = defineComponent({
      setup() {
        useMessage()
        return () => h('div')
      }
    })

    expect(() => mount(BrokenHarness)).toThrow('useMessage should be called inside of UIMessageProvider')
  })

  it.each([
    ['info', 'hello info'],
    ['success', 'hello success'],
    ['warning', 'hello warning'],
    ['error', 'hello error']
  ] as const)('renders and emits messageEvents for %s messages', async (type, content) => {
    const { messageApi, received } = mountMessageHarness()

    messageApi[type](content)
    await flushMessage()

    expect(received).toEqual([{ type, content }])
    expect(document.body.textContent).toContain(content)
  })

  it('automatically dismisses standard messages after the default duration', async () => {
    const { messageApi } = mountMessageHarness()

    messageApi.info('auto dismiss me')
    await flushMessage()
    expect(document.body.textContent).toContain('auto dismiss me')

    await vi.advanceTimersByTimeAsync(3000)
    await flushMessage()
    expect(document.body.textContent).not.toContain('auto dismiss me')
  })

  it('withLoading resolves the original promise result, shows a loading message while pending, and does not emit messageEvents', async () => {
    const { messageApi, received } = mountMessageHarness()

    const resultPromise = messageApi.withLoading(
      new Promise<string>((resolve) => {
        window.setTimeout(() => resolve('done'), 1200)
      }),
      'Loading message...'
    )

    await flushMessage()
    expect(received).toEqual([])
    expect(document.body.textContent).toContain('Loading message...')

    await vi.advanceTimersByTimeAsync(1200)
    await expect(resultPromise).resolves.toBe('done')
    await flushMessage()
    expect(document.body.textContent).not.toContain('Loading message...')
  })

  it('withLoading rethrows promise rejection, removes the loading message, and does not emit messageEvents', async () => {
    const { messageApi, received } = mountMessageHarness()
    const error = new Error('load failed')

    const resultPromise = messageApi.withLoading(
      new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(error), 1200)
      }),
      'Loading message...'
    )
    const rejectionAssertion = expect(resultPromise).rejects.toThrow(error)

    await flushMessage()
    expect(received).toEqual([])
    expect(document.body.textContent).toContain('Loading message...')

    await vi.advanceTimersByTimeAsync(1200)
    await rejectionAssertion
    await flushMessage()
    expect(document.body.textContent).not.toContain('Loading message...')
  })

  describe('native fullscreen messages', () => {
    let fullscreenElement: Element | null

    beforeEach(() => {
      fullscreenElement = null
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement })
    })

    afterEach(() => {
      Reflect.deleteProperty(document, 'fullscreenElement')
    })

    async function changeFullscreen(element: Element | null) {
      fullscreenElement = element
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMessage()
    }

    it('keeps existing and new errors inside native fullscreen and restores them on exit', async () => {
      const root = document.createElement('div')
      const fullscreen = document.createElement('div')
      root.append(fullscreen)
      document.body.append(root)
      const { messageApi } = mountMessageHarness(root)

      messageApi.error('Failed to run project')
      await flushMessage()
      const viewport = root.querySelector('.ui-message-viewport')
      expect(viewport?.parentElement).toBe(root)

      await changeFullscreen(fullscreen)
      expect(viewport?.parentElement).toBe(fullscreen)
      expect(fullscreen.textContent).toContain('Failed to run project')

      messageApi.error('Failed to stop project')
      await flushMessage()
      expect(fullscreen.textContent).toContain('Failed to stop project')

      await changeFullscreen(null)
      expect(viewport?.parentElement).toBe(root)
      expect(viewport?.textContent).toContain('Failed to run project')
      expect(viewport?.textContent).toContain('Failed to stop project')
      expect(document.querySelectorAll('.ui-message-viewport')).toHaveLength(1)
    })

    it('uses an already fullscreen container when the provider mounts', async () => {
      const root = document.createElement('div')
      const fullscreen = document.createElement('div')
      root.append(fullscreen)
      document.body.append(root)
      fullscreenElement = fullscreen
      const { messageApi } = mountMessageHarness(root)

      messageApi.error('Failed to exit full screen')
      await flushMessage()

      expect(fullscreen.querySelector('.ui-message-viewport')?.textContent).toContain('Failed to exit full screen')
    })

    it('keeps messages in their UI root for another root or a fullscreen iframe', async () => {
      const root = document.createElement('div')
      const otherRoot = document.createElement('div')
      const otherFullscreen = document.createElement('div')
      const iframe = document.createElement('iframe')
      root.append(iframe)
      otherRoot.append(otherFullscreen)
      document.body.append(root, otherRoot)
      const { messageApi } = mountMessageHarness(root)
      messageApi.error('Project failed')
      await flushMessage()

      await changeFullscreen(otherFullscreen)
      expect(root.querySelector('.ui-message-viewport')?.parentElement).toBe(root)
      expect(otherFullscreen.querySelector('.ui-message-viewport')).toBeNull()

      await changeFullscreen(iframe)
      expect(root.querySelector('.ui-message-viewport')?.parentElement).toBe(root)
      expect(iframe.querySelector('.ui-message-viewport')).toBeNull()
    })

    it('removes its fullscreen listener on unmount', async () => {
      const addListener = vi.spyOn(document, 'addEventListener')
      const removeListener = vi.spyOn(document, 'removeEventListener')
      const { wrapper } = mountMessageHarness()
      const handler = addListener.mock.calls.find(([type]) => type === 'fullscreenchange')?.[1]
      expect(handler).toBeTypeOf('function')

      wrapper.unmount()

      expect(removeListener).toHaveBeenCalledWith('fullscreenchange', handler)
    })
  })
})
