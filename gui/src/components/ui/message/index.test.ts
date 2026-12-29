import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UIMessageProvider, { useMessageEvents } from './UIMessageProvider.vue'
import { useMessage } from './index'
import UIConfigProvider from '../UIConfigProvider.vue'

enableAutoUnmount(afterEach)

async function flushMessage() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('ui message api regression', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  function mountMessageHarness() {
    const received: Array<{ type: 'info' | 'success' | 'warning' | 'error'; content: string }> = []
    let messageApi!: ReturnType<typeof useMessage>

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

    const wrapper = mount(UIConfigProvider, {
      slots: { default: () => h(UIMessageProvider, null, { default: () => h(Harness) }) },
      attachTo: document.body
    })

    return {
      wrapper,
      messageApi,
      received
    }
  }

  it('only moves messages into a fullscreen container in their own UI root', async () => {
    const game = mountMessageHarness()
    const widget = mountMessageHarness()
    const root = game.wrapper.element
    const otherRoot = widget.wrapper.element
    const preview = document.createElement('div')
    const iframe = document.createElement('iframe')
    root.append(preview, iframe)
    let active: Element | null = null
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => active })
    try {
      game.messageApi.info('Game')
      widget.messageApi.info('Widget')
      await flushMessage()
      active = preview
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMessage()
      expect(preview.textContent).toContain('Game')
      expect(otherRoot.textContent).toContain('Widget')

      active = iframe
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMessage()
      expect(root.querySelector(':scope > .ui-message-viewport')?.textContent).toContain('Game')
      expect(otherRoot.textContent).toContain('Widget')
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
    }
  })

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

  it('skips loading messages for quick success and failure without delaying either result', async () => {
    const { messageApi } = mountMessageHarness()
    await expect(messageApi.withLoading(Promise.resolve('done'), 'Quick success')).resolves.toBe('done')
    const error = new Error('failed')
    await expect(messageApi.withLoading(Promise.reject(error), 'Quick failure')).rejects.toBe(error)
    await vi.advanceTimersByTimeAsync(200)
    expect(document.body.textContent).not.toContain('Quick')
  })

  it('clears pending loading timers when the provider unmounts', () => {
    const { wrapper, messageApi } = mountMessageHarness()
    messageApi.withLoading(new Promise(() => {}), 'Pending')
    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('withLoading resolves the original promise result, shows a loading message while pending, and does not emit messageEvents', async () => {
    const { messageApi, received } = mountMessageHarness()

    const resultPromise = messageApi.withLoading(
      new Promise<string>((resolve) => {
        window.setTimeout(() => resolve('done'), 1200)
      }),
      'Loading message...'
    )

    await vi.advanceTimersByTimeAsync(199)
    expect(document.body.textContent).not.toContain('Loading message...')
    await vi.advanceTimersByTimeAsync(1)
    expect(received).toEqual([])
    expect(document.body.textContent).toContain('Loading message...')

    await vi.advanceTimersByTimeAsync(1000)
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

    await vi.advanceTimersByTimeAsync(200)
    expect(received).toEqual([])
    expect(document.body.textContent).toContain('Loading message...')

    await vi.advanceTimersByTimeAsync(1000)
    await rejectionAssertion
    await flushMessage()
    expect(document.body.textContent).not.toContain('Loading message...')
  })
})
