import { shallowMount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { useContentSize } from '@/utils/dom'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import GenLoading, { loadingDots } from './GenLoading.vue'
import GenerationGame from './GenerationGame.vue'
import { createGame, gameGrid, type Game } from './generation-game'

vi.mock('@/utils/dom', () => ({ useContentSize: vi.fn() }))
vi.mock('@/components/ui', () => ({
  useUIVariables: () => ({ color: { primary: { main: '#36c2cf' } } })
}))

type Field = Parameters<typeof loadingDots>[0]
function field(overrides: Partial<Field> = {}): Field {
  return {
    width: 360,
    height: 360,
    compact: false,
    seed: 0,
    started: 0,
    reduced: false,
    now: 0,
    game: null,
    ...overrides
  }
}

async function setup({ reduced = false, mountGame = false, playable = true } = {}) {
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
    props: { playable },
    slots: { default: 'Generating...' },
    global: {
      stubs: { GenerationGame: !mountGame, GenerationGameResult: true },
      plugins: [createI18n({ lang: 'en' }), createRadar()]
    }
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

describe('loadingDots', () => {
  it.each([
    { width: 140, height: 140, count: 121, first: [10, 10], last: [130, 130] },
    { width: 140, height: 108, count: 88, first: [10, 12], last: [130, 96] },
    { width: 88, height: 66, count: 35, first: [8, 9], last: [80, 57] }
  ])('centers a compact dot grid at $width × $height', ({ width, height, count, first, last }) => {
    const dots = loadingDots(field({ width, height, compact: true }))!
    expect(dots).toHaveLength(count)
    expect([dots[0].x, dots[0].y]).toEqual(first)
    expect([dots.at(-1)!.x, dots.at(-1)!.y]).toEqual(last)
    expect(dots.every((dot) => dot.radius === 1.2)).toBe(true)
  })

  it('returns null for a collapsed viewport', () => {
    expect(loadingDots(field({ width: 200, height: 40 }))).toBeNull()
    expect(loadingDots(field({ width: 8, height: 200 }))).toBeNull()
  })

  it('uses a static reduced-motion field and blends into the maze', () => {
    expect(loadingDots(field({ reduced: true }))!.every((dot) => dot.alpha === 0.45)).toBe(true)
    const game = createGame('ArrowRight', 17, 15, 0)
    const start = loadingDots(field({ game, now: 0 }))!
    const middle = loadingDots(field({ game, now: 120 }))!
    const end = loadingDots(field({ game, now: 240 }))!
    expect(start).toEqual(loadingDots(field())!)
    middle.forEach((dot, index) => {
      expect(dot.alpha).toBeCloseTo((start[index].alpha + end[index].alpha) / 2, 12)
    })
    expect(loadingDots(field({ game, now: 5000 }))).toEqual(end)
  })

  it('fades eaten pellets without aliasing adjacent rows', () => {
    const game = createGame('ArrowRight', 17, 5, 0)
    game.pellets = new Set([16, 17])
    game.eaten.set(16, 1000)
    const at = (now: number) => loadingDots(field({ width: 360, height: 56, game, now }))!
    expect(at(1080).find((dot) => dot.x === 212 && dot.y === 4)!.alpha).toBeCloseTo(0.325, 12)
    expect(at(1160).find((dot) => dot.x === 212 && dot.y === 4)!.alpha).toBe(0)
    expect(at(1160).find((dot) => dot.x === 148 && dot.y === 8)!.alpha).toBe(0.65)
  })
})

describe('GenLoading', () => {
  it('paints a DPR-scaled field in batched alpha buckets and stops scheduling while hidden', async () => {
    const { wrapper, requestFrame, cancelFrame, context } = await setup()
    const canvas = wrapper.get('canvas').element as HTMLCanvasElement
    expect([canvas.width, canvas.height]).toEqual([720, 720])
    expect(context.scale).toHaveBeenCalledExactlyOnceWith(2, 2)
    expect(context.arc).toHaveBeenCalled()
    expect(context.fill.mock.calls.length).toBeLessThanOrEqual(20)
    expect(requestFrame).toHaveBeenCalledOnce()
    await wrapper.setProps({ visible: false })
    expect(cancelFrame).toHaveBeenCalledExactlyOnceWith(1)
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

  it('only mounts the game when playable and preserves the shared grid', async () => {
    const { wrapper, context, requestFrame } = await setup({ playable: false })
    expect(wrapper.findComponent(GenerationGame).exists()).toBe(false)
    await wrapper.setProps({ playable: true })
    const before = new Set(context.arc.mock.calls.map(([x, y, radius]) => `${x},${y},${radius}`))
    const { columns, rows } = gameGrid(360, 360)
    const game = createGame('ArrowRight', columns, rows, 0)
    wrapper.getComponent(GenerationGame).vm.$emit('change', game)
    // Wait for the maze dots to replace the loading field.
    await nextTick()
    context.arc.mockClear()
    context.fill.mockClear()
    requestFrame.mock.lastCall![0](240)
    const pelletCoords = context.arc.mock.calls.map(([x, y, radius]) => `${x},${y},${radius}`)
    expect(pelletCoords).toHaveLength(game.pellets.size)
    expect(pelletCoords.every((coord) => before.has(coord))).toBe(true)
    expect(context.fill).toHaveBeenCalledOnce()
  })

  it('keeps a win visible until its celebration finishes', async () => {
    const { wrapper } = await setup({ mountGame: true })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 360, 360))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    // Wait for the keyboard-started game to render.
    await nextTick()
    const [game] = wrapper.getComponent(GenerationGame).emitted('change')![0] as [Game]
    await wrapper.setProps({ completed: true, playable: false, visible: false })
    expect(game.status).toBe('won')
    expect(wrapper.find('.gen-loading').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.find('.gen-loading').exists()).toBe(false)
  })
})
