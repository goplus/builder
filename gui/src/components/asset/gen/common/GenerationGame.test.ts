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
  it('starts only from the game or page focus and leaves other controls alone', async () => {
    const { wrapper, press } = setup()
    const input = document.createElement('textarea')
    document.body.append(input)
    onTestFinished(() => input.remove())
    input.focus()
    expect((await press('ArrowRight', input)).defaultPrevented).toBe(false)
    expect((await press('ArrowRight', document.body, { ctrlKey: true })).defaultPrevented).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(false)
    expect(wrapper.attributes('tabindex')).toBe('0')
    const root = wrapper.element as HTMLElement
    root.focus()
    expect((await press('ArrowRight', root)).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(wrapper.get('svg').element)
    expect(wrapper.emitted('change')).toEqual([[expect.objectContaining({ status: 'playing' })]])
  })

  it('ignores keys while disabled, hidden, or behind another modal', async () => {
    const { wrapper, press } = setup()
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)
    onTestFinished(() => dialog.remove())
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    dialog.append(wrapper.element)
    expect((await press('ArrowRight')).defaultPrevented).toBe(true)
    await wrapper.get('svg').trigger('keydown', { key: 'Escape' })
    await wrapper.setProps({ enabled: false })
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(false)
  })

  it('does not start an invisible maze in a collapsed viewport', async () => {
    const { wrapper, press } = setup()
    await wrapper.setProps({ viewport: { width: 200, height: 40 } })
    const root = wrapper.element as HTMLElement
    root.focus()
    expect((await press('ArrowRight', root)).defaultPrevented).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(false)
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  it('supports WASD, exposes board accessibility via v-radar, and exits with Escape', async () => {
    const { wrapper, press, radar } = setup()
    await press('w')
    const [game] = wrapper.emitted('change')![0] as [Game]
    expect(game.direction).toBe('ArrowUp')
    for (const [key, direction] of [
      ['a', 'ArrowLeft'],
      ['s', 'ArrowDown'],
      ['d', 'ArrowRight']
    ]) {
      await press(key, wrapper.get('svg').element)
      expect(game.turn).toBe(direction)
    }
    expect(wrapper.attributes('tabindex')).toBe('-1')
    const svg = wrapper.get('svg')
    expect(svg.attributes('tabindex')).toBe('0')
    expect(radar.select('maze-game maze-board')?.getElement()).toBe(svg.element)
    expect(svg.attributes('aria-label')).toBe('Maze game')
    expect(svg.attributes('aria-description')).toBe('Use arrow keys or WASD to move, Escape to exit.')
    await press('Escape', svg.element)
    expect(wrapper.find('svg').exists()).toBe(false)
    expect(wrapper.emitted('change')?.at(-1)).toEqual([null])
  })

  it('pauses while unfocused and resumes with board focus', async () => {
    const { wrapper, press } = setup()
    await press('ArrowRight')
    const [game] = wrapper.emitted('change')![0] as [Game]
    game.ghosts = []
    await vi.advanceTimersByTimeAsync(500)
    expect(game.ticks).toBe(5)
    const button = document.createElement('button')
    document.body.append(button)
    onTestFinished(() => button.remove())
    button.focus()
    await vi.advanceTimersByTimeAsync(500)
    expect(game.ticks).toBe(5)
    wrapper.get('svg').element.focus()
    await vi.advanceTimersByTimeAsync(500)
    expect(game.ticks).toBe(10)
  })

  it('returns to loading after a loss and allows a fresh game next time', async () => {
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

  it('shows the score and exits the celebration when generation completes', async () => {
    const { wrapper, press } = setup()
    await press('ArrowRight')
    const [game] = wrapper.emitted('change')![0] as [Game]
    game.eaten.set(1, 100)
    game.eaten.set(2, 200)
    game.status = 'won'
    // Wait for the result and score to render.
    await nextTick()
    expect(wrapper.get('.game-result [role="status"] .sr-only').text()).toBe('You made it! Score: 2')
    await wrapper.setProps({ completed: true, enabled: false })
    await vi.advanceTimersByTimeAsync(4999)
    expect(wrapper.find('.game-result').exists()).toBe(true)
    await press('Enter', wrapper.get('svg').element)
    expect(wrapper.find('.game-result').exists()).toBe(false)
    expect(wrapper.emitted('change')?.at(-1)).toEqual([null])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores keys when a second nested modal is on top, during IME composition, or when hidden', async () => {
    const { wrapper, press } = setup()
    const outerModal = document.createElement('div')
    outerModal.setAttribute('aria-modal', 'true')
    outerModal.append(wrapper.element)
    document.body.append(outerModal)
    onTestFinished(() => outerModal.remove())

    // Stacked confirmation modal on top of the owning modal must block keys.
    const topModal = document.createElement('div')
    topModal.setAttribute('aria-modal', 'true')
    document.body.append(topModal)
    onTestFinished(() => topModal.remove())
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(false)
    topModal.remove()

    // IME composition must not start the game.
    expect((await press('w', document.body, { isComposing: true })).defaultPrevented).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(false)

    // Zero-size element must not start the game.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0))
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(false)
  })

  it('intercepts Escape before document modal listeners, restores previous focus, and allows dismissing early wins', async () => {
    const { wrapper, press } = setup()
    const button = document.createElement('button')
    document.body.append(button)
    onTestFinished(() => button.remove())

    // Simulate UIModal's bubble-phase Escape listener on document.
    const modalEscape = vi.fn()
    document.addEventListener('keydown', modalEscape)
    onTestFinished(() => document.removeEventListener('keydown', modalEscape))

    button.focus()
    const root = wrapper.element as HTMLElement
    // Start via page focus after tracking previous focus on button.
    document.body.focus()
    await press('ArrowRight')
    expect(document.activeElement).toBe(wrapper.get('svg').element)

    // Clicking outside leaves focus on body; Escape still exits game without triggering modalEscape.
    document.body.focus()
    await press('Escape', document.body)
    expect(wrapper.find('svg').exists()).toBe(false)
    expect(modalEscape).not.toHaveBeenCalled()

    // Starting from focused root restores focus to root on Escape.
    root.focus()
    await press('ArrowRight', root)
    expect(document.activeElement).toBe(wrapper.get('svg').element)
    await press('Escape', wrapper.get('svg').element)
    expect(document.activeElement).toBe(root)

    // Early win (completed=false) can still be dismissed by Escape/Enter even when focus fell to body.
    await press('ArrowRight', root)
    const [game] = wrapper.emitted('change')!.at(-1) as [Game]
    game.status = 'won'
    // Wait for the result screen to render.
    await nextTick()
    document.body.focus()
    await press('Enter', document.body)
    expect(wrapper.find('.game-result').exists()).toBe(false)
    expect(wrapper.attributes('tabindex')).toBe('-1')
  })

  it('hides the board when the viewport shrinks below drawable size mid-game', async () => {
    const { wrapper, press } = setup()
    await press('ArrowRight')
    expect(wrapper.find('svg').exists()).toBe(true)
    await wrapper.setProps({ viewport: { width: 100, height: 30 } })
    expect(wrapper.find('svg').exists()).toBe(false)
  })
})
