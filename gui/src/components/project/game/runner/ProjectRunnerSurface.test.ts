import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { compile } from 'tailwindcss'
import { defineComponent, h, nextTick, ref } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { afterEach, assert, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import { createRadar } from '@/utils/radar'
import { grey } from '@/components/ui/tokens/colors'
import { UI_LAYER_ROOT_ATTR, provideLayerStack } from '@/components/ui/utils'
import ProjectRunnerSurface from './ProjectRunnerSurface.vue'
import surfaceSource from './ProjectRunnerSurface.vue?raw'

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
let viewportSize: Size | null = null
let browserFullscreenElement: Element | null = null
let requestFullscreen = vi.fn<HTMLElement['requestFullscreen']>()
let exitFullscreen = vi.fn<Document['exitFullscreen']>()

function changeBrowserFullscreen(element: Element | null) {
  browserFullscreenElement = element
  document.dispatchEvent(new Event('fullscreenchange'))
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
        const size = target.classList.contains('runner-wrapper') ? viewportSize : { width: 58, height: 58 }
        if (size != null) notify(size)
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
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function mountSurface(
  locale: 'en' | 'zh' = 'en',
  initialViewport: Size | null = { width: 1600, height: 900 },
  stubTooltips = true
) {
  viewportSize = initialViewport
  const project = new GameProject()
  const fullscreen = ref(false)
  const runnerState = ref<'initial' | 'loading' | 'running'>('running')
  const openerDisabled = ref(false)
  const surfaceRef = ref<InstanceType<typeof ProjectRunnerSurface> | null>(null)
  const wrapper = mount(
    defineComponent({
      setup() {
        provideLayerStack()
        return () => [
          h('div', { 'data-test-id': 'preview-controls' }, [
            runnerState.value !== 'initial'
              ? h(
                  'button',
                  {
                    key: 'opener',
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
        stubs: { UITooltip: stubTooltips ? { template: '<slot name="trigger" />' } : false }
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

  return { wrapper, surface, surfaceRef, container, fullscreen, runnerState, openerDisabled, enter, exit, resize }
}

describe('ProjectRunnerSurface fullscreen background', () => {
  beforeAll(async () => {
    // Vitest skips CSS and happy-dom ignores @layer, so load the component and its utility without layers.
    const resolve = createRequire(import.meta.url).resolve
    const theme = await compile('@reference "./src/app.css"; @tailwind utilities;', {
      base: process.cwd(),
      async loadStylesheet(id, base) {
        const path = resolve(id, { paths: [base] })
        return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
      }
    })
    const { descriptor } = parse(surfaceSource)
    const style = document.createElement('style')
    style.textContent = [theme.build(['bg-black']), ...descriptor.styles.map((block) => block.content)].join('\n')
    document.head.append(style)
    return () => style.remove()
  })

  function mountPreview() {
    const preview = mountSurface()
    const { style } = preview.container.element
    style.setProperty('--ui-color-grey-100', grey[100])
    style.setProperty('--ui-color-grey-300', grey[300])
    return preview
  }

  it('uses a black surround only while fullscreen and restores the inline preview on exit', async () => {
    const { container, enter, exit } = mountPreview()
    const background = () => getComputedStyle(container.element).backgroundColor
    expect(background()).toBe('')
    await enter()
    expect(background()).toBe('#000')
    await exit()
    expect(background()).toBe('')
  })

  it('keeps the surround black when the toolbar background changes', async () => {
    const { container, surface, enter } = mountPreview()
    await enter()
    const toolbar = surface.get('.toolbar-zone .header').element
    expect(getComputedStyle(toolbar).backgroundColor).toBe(grey[100])
    container.element.style.setProperty('--ui-color-grey-100', grey[600])
    expect(getComputedStyle(toolbar).backgroundColor).toBe(grey[600])
    expect(getComputedStyle(container.element).backgroundColor).toBe('#000')
  })
})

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

    await opener.trigger('click', { detail: 1 })
    expect(requestFullscreen).toHaveBeenCalledOnce()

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

  it('exits browser fullscreen when the parent clears the fullscreen model', async () => {
    const { fullscreen, surface, enter } = mountSurface()
    await enter()
    fullscreen.value = false
    await flushPromises()

    expect(exitFullscreen).toHaveBeenCalledOnce()
    expect(document.fullscreenElement).toBeNull()
    expect(surface.find('.toolbar-zone').exists()).toBe(false)
  })

  it('does not exit another fullscreen session while its change event is pending', async () => {
    const { wrapper, fullscreen, enter, exit } = mountSurface()
    await enter()
    const outside = wrapper.get('[data-test-id="outside"]').element
    browserFullscreenElement = outside
    await exit()
    expect(exitFullscreen).not.toHaveBeenCalled()

    changeBrowserFullscreen(outside)
    await flushPromises()
    expect(fullscreen.value).toBe(false)
    expect(document.fullscreenElement).toBe(outside)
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

  it('clears fullscreen on unmount and ignores a late fullscreen notification', async () => {
    const addListener = vi.spyOn(document, 'addEventListener')
    const removeListener = vi.spyOn(document, 'removeEventListener')
    const { wrapper, surface, fullscreen, enter } = mountSurface()
    const handler = addListener.mock.calls.find(([type]) => type === 'fullscreenchange')?.[1]
    assert(typeof handler === 'function')
    await enter(1)
    wrapper.unmount()
    expect(removeListener).toHaveBeenCalledWith('fullscreenchange', handler)

    changeBrowserFullscreen(null)
    await handler.call(document, new Event('fullscreenchange'))

    expect(fullscreen.value).toBe(false)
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
  it.each([
    { location: 'right margin', viewport: { width: 1600, height: 900 }, orientation: 'right' },
    { location: 'top margin', viewport: { width: 900, height: 1000 }, orientation: 'top' },
    { location: 'neither margin', viewport: { width: 1200, height: 900 }, orientation: 'right' }
  ])('keeps controls visible using the $location without a reveal trigger', async ({ viewport, orientation }) => {
    const { surface, enter } = mountSurface('en', viewport)
    const game = surface.get('iframe').element
    await enter(1)
    const zone = surface.get('.toolbar-zone')
    expect(zone.classes()).toContain(orientation)
    expect(zone.findAll('.header button')).toHaveLength(3)
    expect(surface.find('.toolbar-reveal').exists()).toBe(false)
    expect(surface.find('.toolbar-dismiss').exists()).toBe(false)

    await zone.trigger('pointerleave', { pointerType: 'mouse' })
    expect(zone.findAll('.header button')).toHaveLength(3)
    expect(surface.get('iframe').element).toBe(game)
  })

  it('keeps controls available before the first measurement and repositions them on resize', async () => {
    const { surface, enter, resize } = mountSurface('en', null)
    await enter(1)
    const game = surface.get('iframe').element
    const zone = surface.get('.toolbar-zone')
    expect(zone.classes()).toContain('right')
    expect(zone.get('.fullscreen-exit').isVisible()).toBe(true)

    await resize({ width: 900, height: 1000 })
    expect(zone.classes()).toContain('top')
    expect(zone.findAll('.header button')).toHaveLength(3)
    expect(surface.get('iframe').element).toBe(game)

    await resize({ width: 1200, height: 900 })
    expect(zone.classes()).toContain('right')
    expect(zone.findAll('.header button')).toHaveLength(3)
    expect(surface.get('iframe').element).toBe(game)
  })
})

describe('ProjectRunnerSurface fullscreen controls and focus', () => {
  it('shows Run and Exit before starting and updates the permanent controls as the game state changes', async () => {
    const { surface, surfaceRef, runnerState, exit } = mountSurface()
    runnerState.value = 'initial'
    await nextTick()
    const game = surface.get('iframe').element
    await surfaceRef.value!.enterFullscreen(new MouseEvent('click', { detail: 1 }))
    await flushPromises()
    const controls = () => surface.findAll('.header button').map((button) => button.attributes('aria-label'))
    expect(controls()).toEqual(['Run', 'Exit full screen'])
    expect(surface.find('.toolbar-reveal').exists()).toBe(false)
    expect(surface.find('.toolbar-dismiss').exists()).toBe(false)

    runnerState.value = 'loading'
    await nextTick()
    expect(controls()).toEqual(['Rerun', 'Stop', 'Exit full screen'])
    runnerState.value = 'running'
    await nextTick()
    expect(controls()).toEqual(['Rerun', 'Stop', 'Exit full screen'])

    await surface.get('.header button[aria-label="Stop"]').trigger('click')
    await flushPromises()
    expect(runnerState.value).toBe('initial')
    expect(controls()).toEqual(['Run', 'Exit full screen'])
    expect(surface.get('iframe').element).toBe(game)
    expect(document.fullscreenElement).toBe(surface.element)

    await exit()
    await surfaceRef.value!.enterFullscreen(new MouseEvent('click', { detail: 1 }))
    await flushPromises()
    expect(controls()).toEqual(['Run', 'Exit full screen'])
    expect(surface.get('iframe').element).toBe(game)
  })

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

  it.each([
    { locale: 'en', rerun: 'Rerun', stop: 'Stop' },
    { locale: 'zh', rerun: '重新运行', stop: '停止' }
  ] as const)('keeps localized accessible names for compact actions in $locale', async ({ locale, rerun, stop }) => {
    const { surface, enter } = mountSurface(locale)
    await enter(1)
    const actions = surface.findAll('.fullscreen-compact-action')
    expect(actions.map((action) => action.attributes('aria-label'))).toEqual([rerun, stop])
    expect(actions.map((action) => action.get('.fullscreen-action-text').text())).toEqual([rerun, stop])
    expect(surface.get('.fullscreen-exit').element).toBe(actions[1].element.nextElementSibling)
  })

  it.each([
    { locale: 'en', state: 'initial', labels: ['Run', 'Exit full screen'] },
    { locale: 'zh', state: 'initial', labels: ['运行', '退出全屏'] },
    { locale: 'en', state: 'running', labels: ['Rerun', 'Stop'] },
    { locale: 'zh', state: 'running', labels: ['重新运行', '停止'] }
  ] as const)(
    'shows localized fullscreen tooltips in $locale while the runner is $state',
    async ({ locale, state, labels }) => {
      vi.useFakeTimers()
      const { surface, surfaceRef, runnerState } = mountSurface(locale, { width: 1600, height: 900 }, false)
      runnerState.value = state
      await nextTick()
      await surfaceRef.value!.enterFullscreen(new MouseEvent('click', { detail: 1 }))
      await flushPromises()

      for (const label of labels) {
        const action = surface.get(`.header button[aria-label="${label}"]`)
        expect(document.querySelector(`[${UI_LAYER_ROOT_ATTR}]`)).toBeNull()

        await action.trigger('mouseenter')
        await vi.advanceTimersByTimeAsync(600)
        await flushPromises()

        const popup = surface.get(`[${UI_LAYER_ROOT_ATTR}]`)
        expect(popup.text()).toBe(label)
        expect(popup.isVisible()).toBe(true)
        expect(popup.element.closest('.project-runner-surface')).toBe(document.fullscreenElement)
        expect(document.querySelectorAll(`[${UI_LAYER_ROOT_ATTR}]`)).toHaveLength(1)

        await action.trigger('mouseleave')
        await vi.advanceTimersByTimeAsync(100)
        await flushPromises()
        expect(document.querySelector(`[${UI_LAYER_ROOT_ATTR}]`)).toBeNull()
      }
    }
  )

  it('does not move focus into the game if the browser immediately cancels fullscreen', async () => {
    const { wrapper, container, fullscreen } = mountSurface()
    const opener = wrapper.get<HTMLButtonElement>('[data-test-id="opener"]').element
    const onFocus = vi.fn()
    container.element.addEventListener('focus', onFocus)
    opener.focus()
    opener.click()
    changeBrowserFullscreen(null)
    await flushPromises()

    expect(requestFullscreen).toHaveBeenCalledOnce()
    expect(fullscreen.value).toBe(false)
    expect(onFocus).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(opener)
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

  it('redirects focus to enabled controls or the preview when none are available', async () => {
    const { surface, container, runnerState, enter } = mountSurface()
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

    for (const button of enabled) button.element.disabled = true
    guards[0].element.focus()
    expect(document.activeElement).toBe(container.element)
  })

  it('focuses the replacement run action when stopping removes the fullscreen opener', async () => {
    const { wrapper, surface, enter, exit } = mountSurface()
    const opener = wrapper.get('[data-test-id="opener"]').element
    await enter()
    await surface.findAll('.fullscreen-compact-action')[1].trigger('click')
    expect(opener.isConnected).toBe(false)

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
