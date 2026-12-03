import { shallowMount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import GenerationGameResult from './GenerationGameResult.vue'

vi.mock('@/components/ui', () => ({
  useUIVariables: () => ({ color: { primary: { main: '#36c2cf', 300: '#8fe3ea' }, yellow: { main: '#f2c94c' } } })
}))

function setup({ reduced = false, rect = new DOMRect(0, 0, 201, 101) } = {}) {
  vi.useFakeTimers()
  const requestFrame = vi.fn().mockReturnValue(7)
  const cancelFrame = vi.fn()
  const media = Object.assign(new EventTarget(), { matches: reduced })
  vi.stubGlobal('matchMedia', () => media)
  vi.stubGlobal('requestAnimationFrame', requestFrame)
  vi.stubGlobal('cancelAnimationFrame', cancelFrame)
  vi.stubGlobal('devicePixelRatio', 1.5)
  const context = {
    globalAlpha: 1,
    scale: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillRect: vi.fn(),
    restore: vi.fn()
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(rect)
  const wrapper = shallowMount(GenerationGameResult, {
    props: { score: 3 },
    global: { plugins: [createI18n({ lang: 'en' })] }
  })
  onTestFinished(() => {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  return { wrapper, requestFrame, cancelFrame, context }
}

describe('GenerationGameResult', () => {
  it('paints a rounded DPR-scaled confetti burst anchored to the first frame timestamp and stops after 1.6 seconds', () => {
    const { wrapper, requestFrame, cancelFrame, context } = setup()
    const canvas = wrapper.get('canvas').element as HTMLCanvasElement
    expect([canvas.width, canvas.height]).toEqual([302, 152])
    expect(context.scale).toHaveBeenCalledExactlyOnceWith(1.5, 1.5)
    // First rAF timestamp may be earlier than performance.now(); anchoring to first frame keeps time = 0.
    requestFrame.mock.lastCall![0](100)
    expect(context.fillRect).toHaveBeenCalledTimes(64)
    expect(context.globalAlpha).toBe(1)
    requestFrame.mock.lastCall![0](1700)
    expect(context.globalAlpha).toBe(0)
    expect(requestFrame).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    expect(cancelFrame).not.toHaveBeenCalled()
  })

  it('cancels an in-flight animation frame on unmount', () => {
    const { wrapper, requestFrame, cancelFrame } = setup()
    requestFrame.mock.lastCall![0](100)
    wrapper.unmount()
    expect(cancelFrame).toHaveBeenCalledExactlyOnceWith(7)
  })

  it('keeps screen-reader status text and skips confetti for reduced motion', () => {
    const { wrapper, requestFrame, cancelFrame } = setup({ reduced: true })
    expect(wrapper.get('[role="status"] .sr-only').text()).toBe('You made it! Score: 3')
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled()
    expect(requestFrame).not.toHaveBeenCalled()
    wrapper.unmount()
    expect(cancelFrame).not.toHaveBeenCalled()
  })

  it('skips confetti for collapsed containers', () => {
    const { requestFrame, cancelFrame } = setup({ rect: new DOMRect(0, 0, 0, 0) })
    expect(requestFrame).not.toHaveBeenCalled()
    expect(cancelFrame).not.toHaveBeenCalled()
  })
})
