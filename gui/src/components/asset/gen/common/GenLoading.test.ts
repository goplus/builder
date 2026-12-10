import { shallowMount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { useContentSize } from '@/utils/dom'
import GenLoading from './GenLoading.vue'

vi.mock('@/utils/dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/dom')>()),
  useContentSize: vi.fn()
}))
vi.mock('@/components/ui', () => ({
  useUIVariables: () => ({ color: { primary: { main: '#36c2cf' } } })
}))

async function setup({
  reduced = false,
  compact = false,
  slot = 'Generating...'
}: { reduced?: boolean; compact?: boolean; slot?: string | null } = {}) {
  vi.useFakeTimers()
  vi.spyOn(performance, 'now').mockReturnValue(0)
  vi.mocked(useContentSize).mockReturnValue(ref({ width: 360, height: 360 }))
  const media = Object.assign(new EventTarget(), { matches: reduced })
  const requestFrame = vi.fn().mockReturnValue(1)
  const cancelFrame = vi.fn()
  vi.stubGlobal('matchMedia', () => media)
  vi.stubGlobal('requestAnimationFrame', requestFrame)
  vi.stubGlobal('cancelAnimationFrame', cancelFrame)
  vi.stubGlobal('devicePixelRatio', 2)
  const context = {
    globalAlpha: 1,
    scale: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn()
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  const wrapper = shallowMount(GenLoading, {
    attachTo: document.body,
    props: { compact },
    slots: slot == null ? {} : { default: slot }
  })
  onTestFinished(() => {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  // Wait for the canvas size watcher to paint.
  await nextTick()
  return { wrapper, media, requestFrame, cancelFrame, context }
}

describe('GenLoading', () => {
  it('paints a DPR-scaled field in batched alpha buckets, throttles frames, and stops while hidden', async () => {
    const { wrapper, requestFrame, cancelFrame, context } = await setup()
    const canvas = wrapper.get('canvas').element as HTMLCanvasElement
    expect([canvas.width, canvas.height]).toEqual([720, 720])
    expect(context.scale).toHaveBeenCalledExactlyOnceWith(2, 2)
    expect(context.arc).toHaveBeenCalled()
    expect(context.fill.mock.calls.length).toBeLessThanOrEqual(20)
    expect(requestFrame).toHaveBeenCalledOnce()

    // Same 30fps bucket skips repainting while still scheduling the next frame.
    const fillCalls = context.fill.mock.calls.length
    requestFrame.mock.lastCall![0](10)
    expect(context.fill.mock.calls.length).toBe(fillCalls)
    expect(requestFrame).toHaveBeenCalledTimes(2)

    // Advancing to the next frame bucket repaints.
    requestFrame.mock.lastCall![0](50)
    expect(context.fill.mock.calls.length).toBeGreaterThan(fillCalls)

    await wrapper.setProps({ visible: false })
    expect(cancelFrame).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('places role="status" only on the message slot', async () => {
    const { wrapper } = await setup()
    expect(wrapper.get('.gen-loading').attributes('role')).toBeUndefined()
    expect(wrapper.get('.message').attributes('role')).toBe('status')
    expect(wrapper.get('.message').attributes('aria-live')).toBe('polite')
  })

  it('omits role="status" for empty compact thumbnails', async () => {
    const { wrapper } = await setup({ compact: true, slot: null })
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('draws once for reduced motion and responds to preference changes', async () => {
    const { media, requestFrame, cancelFrame } = await setup({ reduced: true })
    expect(requestFrame).not.toHaveBeenCalled()
    media.matches = false
    media.dispatchEvent(new Event('change'))
    // Wait for the motion watcher to start animation.
    await nextTick()
    expect(requestFrame).toHaveBeenCalledOnce()
    media.matches = true
    media.dispatchEvent(new Event('change'))
    // Wait for the motion watcher to cancel animation.
    await nextTick()
    expect(cancelFrame).toHaveBeenCalledWith(1)
  })
})
