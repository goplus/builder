import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import GenerationGame from './GenerationGame.vue'
import type { Game } from './generation-game'

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useUIVariables: () => ({})
}))

function setup() {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 320))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const radar = createRadar()
  const wrapper = mount(GenerationGame, {
    attachTo: document.body,
    props: { enabled: true, viewport: { width: 320, height: 320 } },
    global: { plugins: [createI18n({ lang: 'en' }), radar] }
  })
  onTestFinished(() => {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  async function press(key: string, target: EventTarget = document.body, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    // Wait for the key handler to render or update the board.
    await nextTick()
    return event
  }
  return { wrapper, press, radar }
}

describe('GenerationGame', () => {
  it('starts only from unblocked game or page focus and ignores editable, composing, hidden, or backgrounded targets', async () => {
    const { wrapper, press } = setup()
    const input = document.createElement('textarea')
    document.body.append(input)
    onTestFinished(() => input.remove())
    input.focus()
    expect((await press('ArrowRight', input)).defaultPrevented).toBe(false)
    expect((await press('ArrowRight', document.body, { ctrlKey: true })).defaultPrevented).toBe(false)
    expect((await press('w', document.body, { isComposing: true })).defaultPrevented).toBe(false)

    // Zero-size element and disabled state must not start the game.
    const boundsSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    boundsSpy.mockReturnValueOnce(new DOMRect(0, 0, 0, 0))
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    await wrapper.setProps({ enabled: false })
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    await wrapper.setProps({ enabled: true })

    // Owning modal accepts keys unless another stacked modal sits on top.
    const outerModal = document.createElement('div')
    outerModal.setAttribute('aria-modal', 'true')
    document.body.append(outerModal)
    onTestFinished(() => outerModal.remove())
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)

    outerModal.append(wrapper.element)
    const topModal = document.createElement('div')
    topModal.setAttribute('aria-modal', 'true')
    document.body.append(topModal)
    onTestFinished(() => topModal.remove())
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    topModal.remove()

    const root = wrapper.element as HTMLElement
    root.focus()
    expect((await press('ArrowRight', root)).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(wrapper.get('svg').element)
    expect(wrapper.emitted('change')).toEqual([[expect.objectContaining({ status: 'playing' })]])
  })

  it('refuses to start in a collapsed viewport and hides the board when shrunk mid-game', async () => {
    const { wrapper, press } = setup()
    await wrapper.setProps({ viewport: { width: 200, height: 40 } })
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    expect(wrapper.emitted('change')).toBeUndefined()

    await wrapper.setProps({ viewport: { width: 320, height: 320 } })
    await press('ArrowRight')
    expect(wrapper.find('svg').exists()).toBe(true)
    await wrapper.setProps({ viewport: { width: 100, height: 30 } })
    expect(wrapper.find('svg').exists()).toBe(false)
  })

  it('supports WASD, exposes board accessibility via v-radar, and pauses while unfocused', async () => {
    const { wrapper, press, radar } = setup()
    await press('w')
    const [game] = wrapper.emitted('change')![0] as [Game]
    game.ghosts = []
    expect(game.direction).toBe('ArrowUp')
    const svg = wrapper.get('svg')
    for (const [key, direction] of [
      ['a', 'ArrowLeft'],
      ['s', 'ArrowDown'],
      ['d', 'ArrowRight']
    ]) {
      await press(key, svg.element)
      expect(game.turn).toBe(direction)
    }
    expect(radar.select('maze-game maze-board')?.getElement()).toBe(svg.element)
    expect(svg.attributes('aria-label')).toBe('Maze board')

    await vi.advanceTimersByTimeAsync(500)
    expect(game.ticks).toBe(5)
    const button = document.createElement('button')
    document.body.append(button)
    onTestFinished(() => button.remove())
    button.focus()
    await vi.advanceTimersByTimeAsync(500)
    expect(game.ticks).toBe(5)
    svg.element.focus()
    await vi.advanceTimersByTimeAsync(500)
    expect(game.ticks).toBe(10)
  })

  it('returns to loading after a loss and allows a fresh game on the next run', async () => {
    const { wrapper, press } = setup()
    await press('ArrowRight')
    const [game] = wrapper.emitted('change')![0] as [Game]
    game.status = 'caught'
    // Wait for the collision state to render.
    await nextTick()
    expect(wrapper.find('.collision').exists()).toBe(true)
    expect((await press('ArrowLeft', wrapper.get('svg').element)).defaultPrevented).toBe(false)
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.find('svg').exists()).toBe(false)
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)

    await wrapper.setProps({ enabled: false })
    await wrapper.setProps({ enabled: true })
    await press('ArrowRight')
    const [restarted] = wrapper.emitted('change')!.at(-1) as [Game]
    expect(restarted).toMatchObject({ status: 'playing', ticks: 0 })
    expect(restarted.eaten.size).toBe(0)
  })

  it('shows the score, intercepts Escape before modal listeners, and dismisses celebration with Enter/Escape', async () => {
    const { wrapper, press } = setup()
    const modalEscape = vi.fn()
    document.addEventListener('keydown', modalEscape)
    onTestFinished(() => document.removeEventListener('keydown', modalEscape))

    const root = wrapper.element as HTMLElement
    root.focus()
    await press('ArrowRight', root)
    await press('Escape', wrapper.get('svg').element)
    expect(document.activeElement).toBe(root)
    expect(modalEscape).not.toHaveBeenCalled()

    await press('ArrowRight', root)
    const [game] = wrapper.emitted('change')!.at(-1) as [Game]
    game.eaten.set(1, 100)
    game.eaten.set(2, 200)
    game.status = 'won'
    // Wait for the result and score to render.
    await nextTick()
    expect(wrapper.get('.game-result [role="status"] .sr-only').text()).toBe('You made it! Score: 2')

    await wrapper.setProps({ completed: true, enabled: false })
    await vi.advanceTimersByTimeAsync(4999)
    expect(wrapper.find('.game-result').exists()).toBe(true)
    document.body.focus()
    await press('Enter', document.body)
    expect(wrapper.find('.game-result').exists()).toBe(false)
    expect(wrapper.emitted('change')?.at(-1)).toEqual([null])
    expect(vi.getTimerCount()).toBe(0)
  })
})
