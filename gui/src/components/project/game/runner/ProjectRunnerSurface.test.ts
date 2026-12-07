import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import { createRadar } from '@/utils/radar'
import ProjectRunnerSurface from './ProjectRunnerSurface.vue'

const { messageFailure } = vi.hoisted(() => ({ messageFailure: vi.fn() }))

vi.mock('./ProjectRunner.vue', () => ({
  default: { template: '<div><iframe title="Game" /></div>' }
}))
vi.mock('@/utils/exception', async (importOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await importOriginal<object>()),
    useMessageHandle: (fn: (...args: unknown[]) => unknown) => ({
      fn: (...args: unknown[]) => Promise.resolve(fn(...args)).catch(messageFailure),
      isLoading: ref(false)
    })
  }
})

const disposers: Array<() => void> = []
type Size = { width: number; height: number }
const resizeObservers = new Map<Element, (size: Size) => void>()
let viewportSize: Size = { width: 1600, height: 900 }
let browserFullscreenElement: Element | null = null
let requestFullscreen = vi.fn<HTMLElement['requestFullscreen']>()
let exitFullscreen = vi.fn<Document['exitFullscreen']>()

function changeBrowserFullscreen(element: Element | null) {
  browserFullscreenElement = element
  document.dispatchEvent(new Event('fullscreenchange'))
}

function mockPointerCapture(element: Element) {
  const capture = vi.fn()
  const release = vi.fn()
  Object.defineProperties(element, {
    setPointerCapture: { value: capture },
    hasPointerCapture: { value: () => true },
    releasePointerCapture: { value: release }
  })
  return { capture, release }
}

beforeEach(() => {
  messageFailure.mockClear()
  resizeObservers.clear()
  browserFullscreenElement = null
  requestFullscreen = vi.fn(async function (this: HTMLElement) {
    changeBrowserFullscreen(this)
  })
  exitFullscreen = vi.fn(async () => changeBrowserFullscreen(null))
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreen })
  Object.defineProperties(document, {
    fullscreenElement: { configurable: true, get: () => browserFullscreenElement },
    exitFullscreen: { configurable: true, value: exitFullscreen }
  })
  vi.stubGlobal(
    'ResizeObserver',
    class implements ResizeObserver {
      private targets: Element[] = []
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        const notify = (size: Size) => this.callback([{ target, contentRect: size } as ResizeObserverEntry], this)
        this.targets.push(target)
        resizeObservers.set(target, notify)
        notify(target.classList.contains('runner-wrapper') ? viewportSize : { width: 58, height: 58 })
      }
      unobserve(target: Element) {
        resizeObservers.delete(target)
      }
      disconnect() {
        this.targets.forEach((target) => resizeObservers.delete(target))
      }
    }
  )
})

afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen')
  Reflect.deleteProperty(document, 'fullscreenElement')
  Reflect.deleteProperty(document, 'exitFullscreen')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mountSurface(locale: 'en' | 'zh' = 'en', initialViewport: Size = { width: 1600, height: 900 }) {
  viewportSize = initialViewport
  const project = new GameProject()
  const fullscreen = ref(false)
  const runnerState = ref<'initial' | 'loading' | 'running'>('running')
  const openerDisabled = ref(false)
  const surfaceRef = ref<InstanceType<typeof ProjectRunnerSurface> | null>(null)
  const wrapper = mount(
    defineComponent({
      setup() {
        return () => [
          h('div', { 'data-test-id': 'preview-controls' }, [
            runnerState.value !== 'initial'
              ? h(
                  'button',
                  {
                    'data-test-id': 'opener',
                    disabled: openerDisabled.value,
                    onClick: (event: MouseEvent) => surfaceRef.value?.enterFullscreen(event)
                  },
                  'Enter fullscreen'
                )
              : h('button', { 'data-test-id': 'header-run' }, 'Run project')
          ]),
          h(
            ProjectRunnerSurface,
            {
              ref: surfaceRef,
              project,
              fullscreen: fullscreen.value,
              'onUpdate:fullscreen': (value) => (fullscreen.value = value),
              runnerState: runnerState.value,
              onStop: () => {
                runnerState.value = 'initial'
              }
            },
            {
              'inline-overlay': () =>
                runnerState.value === 'initial' ? h('button', { 'data-test-id': 'inline-run' }, 'Run project') : null
            }
          ),
          h('button', { 'data-test-id': 'outside' }, 'Outside')
        ]
      }
    }),
    {
      attachTo: document.body,
      global: {
        plugins: [createRadar()],
        mocks: { $t: (message: { en: string; zh: string }) => message[locale] },
        stubs: { UITooltip: { template: '<slot name="trigger" />' } }
      }
    }
  )
  disposers.push(
    () => wrapper.unmount(),
    () => project.dispose()
  )
  const surface = wrapper.getComponent(ProjectRunnerSurface)
  const container = surface.get<HTMLElement>('.runner-wrapper')

  async function enter(detail = 0) {
    const opener = wrapper.get<HTMLButtonElement>('[data-test-id="opener"]')
    opener.element.focus()
    await opener.trigger('click', { detail })
    await flushPromises()
  }

  async function exit() {
    const button = surface.get<HTMLButtonElement>('.fullscreen-exit')
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
  }

  async function resize(size: Size) {
    viewportSize = size
    resizeObservers.get(container.element)?.(size)
    await nextTick()
  }

  return { wrapper, surface, container, fullscreen, runnerState, openerDisabled, enter, exit, resize }
}

describe('ProjectRunnerSurface native fullscreen', () => {
  it('names the fullscreen dialog after the project and removes modality when exiting', async () => {
    const { surface, runnerState, enter, exit } = mountSurface()
    const project = surface.props('project')
    project.setDisplayName('Portrait adventure')
    expect(surface.attributes('role')).toBeUndefined()
    expect(surface.attributes('aria-modal')).toBeUndefined()

    await enter(1)
    expect(surface.attributes('role')).toBe('dialog')
    expect(surface.attributes('aria-modal')).toBe('true')
    expect(surface.attributes('aria-label')).toBe('Portrait adventure')
    expect(surface.get('span[tabindex="0"]').element.closest('[aria-modal="true"]')).toBe(surface.element)

    project.setDisplayName('Renamed adventure')
    runnerState.value = 'initial'
    await nextTick()
    expect(surface.attributes('aria-label')).toBe('Renamed adventure')
    expect(surface.get('.fullscreen-exit').attributes('aria-description')).toBe('Click to exit full screen')

    await exit()
    expect(surface.attributes('role')).toBeUndefined()
    expect(surface.attributes('aria-modal')).toBeUndefined()
  })

  it('requests fullscreen in the click stack and updates state only after the browser enters', async () => {
    let finishRequest!: () => void
    requestFullscreen.mockImplementationOnce(() => new Promise<void>((resolve) => (finishRequest = resolve)))
    const { wrapper, surface, fullscreen } = mountSurface()
    const opener = wrapper.get('[data-test-id="opener"]')
    opener.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))

    expect(requestFullscreen).toHaveBeenCalledExactlyOnceWith({ navigationUI: 'hide' })
    expect(requestFullscreen.mock.contexts[0]).toBe(surface.element)
    expect(fullscreen.value).toBe(false)
    expect(surface.classes()).not.toContain('fullscreen')

    changeBrowserFullscreen(surface.element)
    finishRequest()
    await flushPromises()
    expect(fullscreen.value).toBe(true)
    expect(surface.classes()).toContain('fullscreen')
  })

  it('returns to the inline preview when the browser exits fullscreen with Escape', async () => {
    const { wrapper, surface, fullscreen, container, enter } = mountSurface()
    const game = surface.get('iframe').element
    await enter(1)
    expect(document.fullscreenElement).toBe(surface.element)

    changeBrowserFullscreen(null)
    await flushPromises()
    expect(fullscreen.value).toBe(false)
    expect(surface.classes()).not.toContain('fullscreen')
    expect(container.classes()).not.toContain('fullscreen')
    expect(surface.get('iframe').element).toBe(game)
    expect(document.activeElement).toBe(wrapper.get('[data-test-id="opener"]').element)
    expect(exitFullscreen).not.toHaveBeenCalled()
  })

  it('exits through the browser API and keeps the existing game iframe', async () => {
    const { surface, container, enter, exit } = mountSurface()
    const game = surface.get('iframe').element
    await enter(1)
    expect(surface.get('iframe').element).toBe(game)

    await exit()
    expect(exitFullscreen).toHaveBeenCalledOnce()
    expect(document.fullscreenElement).toBeNull()
    expect(container.classes()).not.toContain('fullscreen')
    expect(surface.get('iframe').element).toBe(game)
  })

  it('keeps the inline preview usable when fullscreen is rejected', async () => {
    requestFullscreen.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'))
    const { wrapper, surface, fullscreen, enter } = mountSurface()
    await enter(1)

    expect(fullscreen.value).toBe(false)
    expect(surface.classes()).not.toContain('fullscreen')
    expect(surface.find('.toolbar-zone').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-test-id="opener"]').element)
    expect(messageFailure).toHaveBeenCalledOnce()
  })

  it('keeps fullscreen and the game when the browser rejects an exit request', async () => {
    const { surface, fullscreen, enter, exit } = mountSurface()
    await enter(1)
    const game = surface.get('iframe').element
    exitFullscreen.mockRejectedValueOnce(new DOMException('Exit failed', 'InvalidStateError'))

    await exit()
    expect(fullscreen.value).toBe(true)
    expect(document.fullscreenElement).toBe(surface.element)
    expect(surface.get('iframe').element).toBe(game)
  })

  it('clears its fullscreen model and listener when the fullscreen element is removed', async () => {
    const { wrapper, surface, fullscreen, enter } = mountSurface()
    await enter(1)
    const removeListener = vi.spyOn(document, 'removeEventListener')
    wrapper.unmount()
    changeBrowserFullscreen(null)
    await flushPromises()

    expect(fullscreen.value).toBe(false)
    expect(removeListener).toHaveBeenCalledWith('fullscreenchange', expect.any(Function))
    expect(surface.emitted('update:fullscreen')).toEqual([[true], [false]])
  })

  it('does not exit another element fullscreen session when unmounted', async () => {
    const { wrapper } = mountSurface()
    const outside = wrapper.get('[data-test-id="outside"]').element
    changeBrowserFullscreen(outside)
    await flushPromises()

    wrapper.unmount()
    await flushPromises()
    expect(exitFullscreen).not.toHaveBeenCalled()
    expect(document.fullscreenElement).toBe(outside)
  })

  it('ignores a pending fullscreen request rejected after its element is removed', async () => {
    let rejectRequest!: (error: Error) => void
    requestFullscreen.mockImplementationOnce(() => new Promise<void>((_, reject) => (rejectRequest = reject)))
    const { wrapper, surface, fullscreen, enter } = mountSurface()
    await enter(1)
    wrapper.unmount()
    const nextAction = document.createElement('button')
    document.body.append(nextAction)
    nextAction.focus()

    rejectRequest(new TypeError('Fullscreen element is not connected'))
    await flushPromises()
    expect(fullscreen.value).toBe(false)
    expect(surface.emitted('update:fullscreen')).toBeUndefined()
    expect(document.activeElement).toBe(nextAction)
    expect(messageFailure).not.toHaveBeenCalled()
  })
})

describe('ProjectRunnerSurface fullscreen toolbar placement', () => {
  it('uses the right-side margin when it has enough space', async () => {
    const { surface, enter } = mountSurface('en', { width: 1600, height: 900 })
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    expect(zone.classes()).toContain('right')
    expect(zone.classes()).not.toContain('no-space')
  })

  it('uses the top margin when the right-side margin is too small', async () => {
    const { surface, enter } = mountSurface('en', { width: 900, height: 1000 })
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    expect(zone.classes()).toContain('top')
    expect(zone.classes()).not.toContain('no-space')
  })

  it('requires a click or drag to reveal controls when neither margin fits them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { surface, enter } = mountSurface('en', { width: 1200, height: 900 })
    await enter(1)
    const game = surface.get('iframe').element
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get('.toolbar-reveal')
    expect(zone.classes()).toContain('right')
    expect(zone.classes()).toContain('no-space')

    await trigger.trigger('pointerenter', { pointerType: 'mouse' })
    expect(zone.classes()).not.toContain('open')
    await trigger.trigger('click')
    expect(zone.classes()).toContain('open')
    await trigger.trigger('click')
    expect(zone.classes()).not.toContain('open')

    mockPointerCapture(trigger.element)
    await trigger.trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 100 })
    await trigger.trigger('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
    await trigger.trigger('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
    expect(zone.classes()).toContain('open')
    await trigger.trigger('click')
    expect(zone.classes()).toContain('open')
    vi.runOnlyPendingTimers()
    await trigger.trigger('click')
    expect(zone.classes()).not.toContain('open')
    expect(surface.get('iframe').element).toBe(game)
  })

  it('recalculates placement on resize and closes hover controls when neither margin fits', async () => {
    const { surface, enter, resize } = mountSurface()
    await enter(1)
    const game = surface.get('iframe').element
    const zone = surface.get('.toolbar-zone')
    expect(zone.classes()).toContain('right')
    await zone.get('.toolbar-reveal').trigger('pointerenter', { pointerType: 'mouse' })
    expect(zone.classes()).toContain('open')

    await resize({ width: 900, height: 1000 })
    expect(zone.classes()).toContain('top')
    expect(surface.get('iframe').element).toBe(game)
    await resize({ width: 1200, height: 900 })
    expect(zone.classes()).toContain('no-space')
    expect(zone.classes()).not.toContain('open')
    expect(surface.get('iframe').element).toBe(game)
  })
})

describe('ProjectRunnerSurface fullscreen controls and focus', () => {
  it('moves keyboard focus into fullscreen and restores the opener on exit', async () => {
    const { wrapper, surface, enter, exit } = mountSurface()
    await enter()
    expect(document.activeElement).toBe(surface.get('.toolbar-zone .header button').element)

    await exit()
    expect(document.activeElement).toBe(wrapper.get('[data-test-id="opener"]').element)
  })

  it('keeps the toolbar unfocused when the same opener is clicked after a keyboard exit', async () => {
    const { container, enter, exit } = mountSurface()
    await enter()
    await exit()

    await enter(1)
    expect(document.activeElement).toBe(container.element)
  })

  it('lets touch users reveal and dismiss the controls without leaving fullscreen', async () => {
    const { surface, container, enter, exit } = mountSurface()
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get('.toolbar-reveal')
    expect(trigger.attributes('aria-label')).toBe('Show fullscreen controls')
    expect(zone.classes()).not.toContain('pinned')

    await trigger.trigger('click')
    expect(zone.classes()).toContain('pinned')
    expect(surface.find('.toolbar-dismiss').exists()).toBe(false)
    await trigger.trigger('click')
    expect(zone.classes()).not.toContain('pinned')
    expect(document.activeElement).toBe(container.element)
    expect(container.classes()).toContain('fullscreen')

    await trigger.trigger('click')
    await exit()
    await enter(1)
    expect(surface.get('.toolbar-zone').classes()).not.toContain('pinned')
  })

  it('reveals controls on mouse hover and dismisses them when the pointer leaves', async () => {
    const { surface, enter } = mountSurface()
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get('.toolbar-reveal')

    await trigger.trigger('pointerenter', { pointerType: 'mouse' })
    expect(zone.classes()).toContain('open')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    await zone.trigger('pointerleave', { pointerType: 'mouse' })
    expect(zone.classes()).not.toContain('open')
    expect(trigger.attributes('aria-expanded')).toBe('false')
  })

  it('closes hovered controls on the first click and toggles them from the same trigger', async () => {
    const { surface, container, enter } = mountSurface()
    await enter(1)
    const game = surface.get('iframe').element
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get('.toolbar-reveal')

    await trigger.trigger('pointerenter', { pointerType: 'mouse' })
    expect(zone.classes()).toContain('open')
    expect(zone.classes()).not.toContain('pinned')

    await trigger.trigger('click')
    expect(zone.classes()).not.toContain('open')
    expect(zone.classes()).not.toContain('pinned')
    expect(document.activeElement).toBe(container.element)

    await trigger.trigger('click')
    expect(zone.classes()).toContain('open')
    expect(zone.classes()).toContain('pinned')
    await zone.trigger('pointerleave', { pointerType: 'mouse' })
    expect(zone.classes()).toContain('open')

    await trigger.trigger('click')
    expect(zone.classes()).not.toContain('open')
    expect(zone.classes()).not.toContain('pinned')
    expect(surface.get('iframe').element).toBe(game)
    expect(document.fullscreenElement).toBe(surface.element)
  })

  it.each([
    { locale: 'en', show: 'Show fullscreen controls', hide: 'Hide fullscreen controls' },
    { locale: 'zh', show: '显示全屏工具栏', hide: '隐藏全屏工具栏' }
  ] as const)('updates the shared toggle state and accessible name in $locale', async ({ locale, show, hide }) => {
    const { surface, enter } = mountSurface(locale)
    await enter(1)
    const trigger = surface.get('.toolbar-reveal')
    expect(trigger.attributes('aria-label')).toBe(show)
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(trigger.classes()).not.toContain('expanded')

    await trigger.trigger('click')
    expect(trigger.attributes('aria-label')).toBe(hide)
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(trigger.classes()).toContain('expanded')

    await trigger.trigger('click')
    expect(trigger.attributes('aria-label')).toBe(show)
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(trigger.classes()).not.toContain('expanded')
  })

  it('keeps the shared toggle in the tab order and handles keyboard-generated activation', async () => {
    const { surface, enter } = mountSurface()
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get<HTMLButtonElement>('.toolbar-reveal')
    expect(trigger.element.tabIndex).toBe(0)

    trigger.element.focus()
    expect(document.activeElement).toBe(trigger.element)
    await trigger.trigger('click', { detail: 0 })
    expect(zone.classes()).toContain('open')
    expect(trigger.attributes('aria-expanded')).toBe('true')

    await trigger.trigger('click', { detail: 0 })
    expect(zone.classes()).not.toContain('open')
    expect(trigger.attributes('aria-expanded')).toBe('false')
  })

  it('keeps controls open after an inward touch drag and its synthetic click', async () => {
    const { surface, enter } = mountSurface()
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get('.toolbar-reveal')
    const { capture, release } = mockPointerCapture(trigger.element)

    await trigger.trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 100 })
    await trigger.trigger('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
    await trigger.trigger('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
    await trigger.trigger('click')

    expect(capture).toHaveBeenCalledExactlyOnceWith(1)
    expect(release).toHaveBeenCalledExactlyOnceWith(1)
    expect(zone.classes()).toContain('pinned')
    expect(zone.classes()).toContain('open')
    expect(document.fullscreenElement).toBe(surface.element)
  })

  it('cancels controls opened by an interrupted inward drag', async () => {
    const { surface, enter } = mountSurface()
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    const trigger = zone.get('.toolbar-reveal')
    const { release } = mockPointerCapture(trigger.element)

    await trigger.trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 100 })
    await trigger.trigger('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
    expect(zone.classes()).toContain('pinned')

    await trigger.trigger('pointercancel', { pointerId: 1, pointerType: 'touch' })
    expect(release).toHaveBeenCalledExactlyOnceWith(1)
    expect(zone.classes()).not.toContain('pinned')
    expect(zone.classes()).not.toContain('open')
    expect(document.fullscreenElement).toBe(surface.element)
  })

  it('accepts a fresh tap after a drag is interrupted by leaving and reentering fullscreen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { surface, enter } = mountSurface()
    await enter(1)
    const trigger = surface.get('.toolbar-reveal')
    mockPointerCapture(trigger.element)

    await trigger.trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 100 })
    await trigger.trigger('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
    expect(surface.get('.toolbar-zone').classes()).toContain('pinned')
    changeBrowserFullscreen(null)
    await trigger.trigger('pointerup', { pointerId: 1, pointerType: 'touch' })
    await flushPromises()

    await enter(1)
    const reopened = surface.get('.toolbar-reveal')
    mockPointerCapture(reopened.element)
    await reopened.trigger('pointerdown', { button: 0, pointerId: 2, pointerType: 'touch' })
    await reopened.trigger('pointerup', { pointerId: 2, pointerType: 'touch' })
    await reopened.trigger('click')
    expect(surface.get('.toolbar-zone').classes()).toContain('pinned')
    expect(surface.get('.toolbar-zone').classes()).toContain('open')
  })

  it.each([
    { locale: 'en', rerun: 'Rerun', stop: 'Stop' },
    { locale: 'zh', rerun: '重新运行', stop: '停止' }
  ] as const)('keeps localized accessible names for compact actions in $locale', async ({ locale, rerun, stop }) => {
    const { surface, enter } = mountSurface(locale)
    await enter(1)
    await surface.get('.toolbar-reveal').trigger('click')
    const actions = surface.findAll('.fullscreen-compact-action')
    expect(actions.map((action) => action.attributes('aria-label'))).toEqual([rerun, stop])
    expect(actions.map((action) => action.get('.fullscreen-action-text').text())).toEqual([rerun, stop])
    expect(surface.get('.fullscreen-exit').element).toBe(actions[1].element.nextElementSibling)
  })

  it('preserves game focus acquired before the browser reports fullscreen entry', async () => {
    let finishRequest!: () => void
    requestFullscreen.mockImplementationOnce(() => new Promise<void>((resolve) => (finishRequest = resolve)))
    const { surface, enter } = mountSurface()
    await enter()
    const game = surface.get<HTMLIFrameElement>('iframe')
    game.element.focus()

    changeBrowserFullscreen(surface.element)
    finishRequest()
    await flushPromises()
    expect(document.activeElement).toBe(game.element)
  })

  it('redirects the focus guards to enabled toolbar controls', async () => {
    const { surface, runnerState, enter } = mountSurface()
    runnerState.value = 'loading'
    await enter()
    const buttons = surface.findAll<HTMLButtonElement>('.toolbar-zone .header button')
    const enabled = buttons.filter((button) => !button.element.disabled)
    const guards = surface.findAll<HTMLElement>('span[tabindex="0"]')
    expect(surface.get<HTMLButtonElement>('.fullscreen-compact-action').element.disabled).toBe(true)
    expect(document.activeElement).toBe(enabled[0].element)

    guards[0].element.focus()
    expect(document.activeElement).toBe(enabled.at(-1)?.element)
    guards[1].element.focus()
    expect(document.activeElement).toBe(enabled[0].element)
  })

  it('focuses the replacement run action when stopping removes the fullscreen opener', async () => {
    const { wrapper, surface, enter, exit } = mountSurface()
    await enter()
    await surface.findAll('.fullscreen-compact-action')[1].trigger('click')
    expect(wrapper.find('[data-test-id="opener"]').exists()).toBe(false)

    await exit()
    expect(document.activeElement).toBe(wrapper.get('[data-test-id="header-run"]').element)
  })

  it('falls back to the preview container when the opener becomes disabled', async () => {
    const { container, openerDisabled, enter, exit } = mountSurface()
    await enter()
    openerDisabled.value = true
    await nextTick()

    await exit()
    expect(document.activeElement).toBe(container.element)
  })

  it('preserves focus moved outside the preview before the browser finishes exiting', async () => {
    let finishExit!: () => void
    exitFullscreen.mockImplementationOnce(() => new Promise<void>((resolve) => (finishExit = resolve)))
    const { wrapper, surface, container, enter } = mountSurface()
    await enter()
    await surface.get('.fullscreen-exit').trigger('click')
    const outside = wrapper.get<HTMLButtonElement>('[data-test-id="outside"]')
    outside.element.focus()

    changeBrowserFullscreen(null)
    finishExit()
    await flushPromises()
    expect(container.classes()).not.toContain('fullscreen')
    expect(document.activeElement).toBe(outside.element)
  })
})
