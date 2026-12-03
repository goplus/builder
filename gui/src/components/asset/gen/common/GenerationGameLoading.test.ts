import { shallowMount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { useContentSize } from '@/utils/dom'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import GenerationGame from './GenerationGame.vue'
import GenerationGameLoading, { gameLoadingDots } from './GenerationGameLoading.vue'
import { createGame, gameGrid, type Game } from './generation-game'

vi.mock('@/utils/dom', () => ({ useContentSize: vi.fn() }))
vi.mock('@/components/ui', () => ({
  useUIVariables: () => ({ color: { primary: { main: '#36c2cf' } } })
}))

type Field = Parameters<typeof gameLoadingDots>[0]
function field(overrides: Partial<Field> = {}): Field {
  return {
    width: 360,
    height: 360,
    seed: 0,
    started: 0,
    reduced: false,
    now: 0,
    game: null,
    ...overrides
  }
}

async function setup({ reduced = false, mountGame = false } = {}) {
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
  const wrapper = shallowMount(GenerationGameLoading, {
    attachTo: document.body,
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

describe('gameLoadingDots', () => {
  it('returns null for a collapsed viewport', () => {
    expect(gameLoadingDots(field({ width: 200, height: 40 }))).toBeNull()
    expect(gameLoadingDots(field({ width: 8, height: 200 }))).toBeNull()
  })

  it('uses a static reduced-motion field and blends into the maze', () => {
    expect(gameLoadingDots(field({ reduced: true }))!.every((dot) => dot.alpha === 0.45)).toBe(true)
    const game = createGame('ArrowRight', 17, 15, 0)
    const start = gameLoadingDots(field({ game, now: 0 }))!
    const middle = gameLoadingDots(field({ game, now: 120 }))!
    const end = gameLoadingDots(field({ game, now: 240 }))!
    expect(start).toEqual(gameLoadingDots(field())!)
    middle.forEach((dot, index) => {
      expect(dot.alpha).toBeCloseTo((start[index].alpha + end[index].alpha) / 2, 12)
    })
    expect(gameLoadingDots(field({ game, now: 5000 }))).toEqual(end)
  })

  it('fades eaten pellets without aliasing adjacent rows and clears immediately for reduced motion', () => {
    const game = createGame('ArrowRight', 17, 5, 0)
    game.pellets = new Set([16, 17])
    game.eaten.set(16, 1000)
    const at = (now: number, reduced = false) => gameLoadingDots(field({ width: 360, height: 56, game, now, reduced }))!
    expect(at(1080).find((dot) => dot.x === 212 && dot.y === 4)!.alpha).toBeCloseTo(0.325, 12)
    expect(at(1160).find((dot) => dot.x === 212 && dot.y === 4)!.alpha).toBe(0)
    expect(at(1160).find((dot) => dot.x === 148 && dot.y === 8)!.alpha).toBe(0.65)
    expect(at(1080, true).find((dot) => dot.x === 212 && dot.y === 4)!.alpha).toBe(0)
  })
})

describe('GenerationGameLoading', () => {
  it('preserves the shared grid, repaints eaten pellets, and renders an accessible footer score', async () => {
    const { wrapper, context, requestFrame } = await setup()
    const before = new Set(context.arc.mock.calls.map(([x, y, radius]) => `${x},${y},${radius}`))
    const { columns, rows } = gameGrid(360, 360)
    const game = reactive(createGame('ArrowRight', columns, rows, 0))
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

    // Footer renders message in its own status region and score with screen-reader text and valid text-hint-2 token.
    expect(wrapper.get('.gen-loading').attributes('role')).toBeUndefined()
    expect(wrapper.get('.message [role="status"]').text()).toContain('Generating...')
    expect(wrapper.get('.message .sr-only').text()).toBe(`Dots: 0 of ${game.pellets.size}`)
    expect(wrapper.html()).not.toContain('text-hint"')

    // Eating a pellet triggers repaint and schedules fade frames.
    const firstPellet = game.pellets.values().next().value!
    const framesBeforeEat = requestFrame.mock.calls.length
    game.eaten.set(firstPellet, 300)
    // Wait for the eaten-size watcher to repaint the faded pellet.
    await nextTick()
    expect(requestFrame.mock.calls.length).toBeGreaterThan(framesBeforeEat)
    expect(wrapper.get('.message .sr-only').text()).toBe(`Dots: 1 of ${game.pellets.size}`)
  })

  it('keeps a win visible until its celebration finishes when completed, but exits immediately on failure', async () => {
    const { wrapper } = await setup({ mountGame: true })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 360, 360))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    // Wait for the keyboard-started game to render.
    await nextTick()
    const [game] = wrapper.getComponent(GenerationGame).emitted('change')![0] as [Game]
    await wrapper.setProps({ completed: true, visible: false })
    expect(game.status).toBe('won')
    expect(wrapper.find('.gen-loading').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.find('.gen-loading').exists()).toBe(false)

    // When a player wins early and generation subsequently fails (visible=false, completed=false), exit immediately.
    await wrapper.setProps({ completed: false, visible: true })
    // Wait for the loading overlay to remount.
    await nextTick()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    // Wait for the restarted game to render.
    await nextTick()
    const [earlyWin] = wrapper.getComponent(GenerationGame).emitted('change')!.at(-1) as [Game]
    earlyWin.status = 'won'
    // Wait for win celebration state.
    await nextTick()
    await wrapper.setProps({ visible: false, completed: false })
    expect(wrapper.find('.gen-loading').exists()).toBe(false)
  })
})
