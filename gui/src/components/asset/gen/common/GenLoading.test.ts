import { shallowMount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { useContentSize } from '@/utils/dom'
import { compactGrid, defaultGrid, fieldDots } from './dot-field'
import GenLoading from './GenLoading.vue'

vi.mock('@/utils/dom', () => ({ useContentSize: vi.fn() }))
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
    slots: slot == null ? {} : { default: slot },
    global: { stubs: {} }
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

describe('fieldDots', () => {
  it.each([
    { width: 140, height: 140, count: 121, first: [10, 10], last: [130, 130] },
    { width: 140, height: 108, count: 88, first: [10, 12], last: [130, 96] },
    { width: 88, height: 66, count: 35, first: [8, 9], last: [80, 57] }
  ])('centers a compact dot grid at $width × $height', ({ width, height, count, first, last }) => {
    const dots = fieldDots({
      width,
      height,
      grid: compactGrid(width, height),
      clipped: true,
      radius: 1.2,
      seed: 0,
      time: 0,
      reduced: false
    })!
    expect(dots).toHaveLength(count)
    expect([dots[0].x, dots[0].y]).toEqual(first)
    expect([dots.at(-1)!.x, dots.at(-1)!.y]).toEqual(last)
    expect(dots.every((dot) => dot.radius === 1.2)).toBe(true)
  })

  it('reserves the status row and scales the default grid to the available width', () => {
    const grid = defaultGrid(400, 240)
    expect(grid.columns).toBe(19)
    expect(grid.rows).toBe(9)
    expect(grid.spacing).toBeCloseTo(392 / 18)
    expect(grid.x).toBeCloseTo(4)
    expect(grid.y).toBeCloseTo(16.8888888889)
  })

  it('returns null for a collapsed default viewport and draws static dots for reduced motion', () => {
    expect(
      fieldDots({
        width: 4,
        height: 4,
        grid: { columns: 1, rows: 1, spacing: 0.5, x: 0, y: 0 },
        clipped: false,
        radius: 1.7,
        seed: 0,
        time: 0,
        reduced: false
      })
    ).toBeNull()
    const dots = fieldDots({
      width: 360,
      height: 360,
      grid: defaultGrid(360, 360),
      clipped: false,
      radius: 1.7,
      seed: 0,
      time: 0,
      reduced: true
    })!
    expect(dots.length).toBeGreaterThan(0)
    expect(dots.every((dot) => dot.alpha === 0.45)).toBe(true)
  })
})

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
    expect(wrapper.get('.message').classes()).toEqual(expect.arrayContaining(['text-xs', 'text-hint-2']))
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
