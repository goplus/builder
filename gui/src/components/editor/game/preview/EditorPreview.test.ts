import { flushPromises, shallowMount } from '@vue/test-utils'
import { shallowReactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Cancelled } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import type { SpxLog } from '@/components/project/game/runner/spx-log'
import { Runtime, type RunningState } from '../editor-state/runtime'
import EditorPreview from './EditorPreview.vue'

const { useGameEditorState } = vi.hoisted(() => ({ useGameEditorState: vi.fn() }))
vi.mock('../GameEditorStateProvider.vue', () => ({ useGameEditorState }))
vi.mock('@/utils/i18n', () => ({ useI18n: () => ({ t: (msg: { en: string }) => msg.en }) }))
vi.mock('@/utils/exception', async (importOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await importOriginal<object>()),
    capture: vi.fn(),
    useMessageHandle: (fn: () => Promise<unknown>) => ({ fn, isLoading: ref(false) })
  }
})
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useConfirmDialog: () => vi.fn()
}))
vi.mock('../spx-code-editor', () => ({
  useCodeEditor: () => ({ diagnosticWorkspace: async () => ({ items: [] }) }),
  DiagnosticSeverity: { Error: 1 },
  textDocumentId2CodeFileName: vi.fn(),
  getInvalidMonitors: async () => []
}))
vi.mock('./stage-viewer/StageViewer.vue', () => ({ default: { template: '<div />' } }))

const disposers: Array<() => void> = []
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()))

type RunnerStub = { $emit(event: string, ...args: unknown[]): void }

function spxLog(msg: string): SpxLog {
  return { level: 'INFO', time: '2026-11-12T00:00:00Z', msg, function: 'main', file: 'main.spx', line: 1 }
}

function mountPreview() {
  const project = new GameProject()
  const runtime = new Runtime(project)
  const state = shallowReactive({ project, runtime, rulerEnabled: false })
  useGameEditorState.mockReturnValue(state)
  const run = vi.fn(async function (this: RunnerStub) {
    this.$emit('start')
    return 'files-hash'
  })
  const stop = vi.fn(async () => {})
  const enterFullscreen = vi.fn()
  const wrapper = shallowMount(EditorPreview, {
    global: {
      directives: { radar: {} },
      mocks: { $t: (msg: { en: string }) => msg.en },
      renderStubDefaultSlot: true,
      stubs: {
        UITooltip: { template: '<slot name="trigger" />' },
        ProjectRunnerSurface: {
          name: 'ProjectRunnerSurface',
          props: ['onRun', 'onRerun', 'onStop'],
          template: '<div />',
          methods: {
            run,
            stop,
            enterFullscreen,
            async rerun() {
              await stop()
              return run.call(this)
            }
          }
        }
      }
    }
  })
  disposers.push(
    () => wrapper.unmount(),
    () => runtime.dispose()
  )
  const surface = wrapper.getComponent({ name: 'ProjectRunnerSurface' })
  async function toggleFullscreen() {
    surface.vm.$emit('update:fullscreen', true)
    await flushPromises()
    surface.vm.$emit('update:fullscreen', false)
    await flushPromises()
  }
  return { wrapper, state, runtime, surface, run, stop, toggleFullscreen, enterFullscreen }
}

describe('Editor Preview execution lifecycle', () => {
  it('enters and leaves fullscreen before running without starting a debug session', async () => {
    const { wrapper, surface, enterFullscreen, runtime, run } = mountPreview()
    const host = wrapper.get<HTMLElement>('.runner-host').element
    expect(host.style.display).toBe('none')
    await wrapper.get('[icon="enterFullScreen"]').trigger('click')
    expect(enterFullscreen).toHaveBeenCalledOnce()
    surface.vm.$emit('update:fullscreen', true)
    await flushPromises()
    expect(host.style.display).toBe('')
    expect(runtime.running).toEqual({ mode: 'none' })
    surface.vm.$emit('update:fullscreen', false)
    await flushPromises()
    expect(host.style.display).toBe('none')
    expect(runtime.running).toEqual({ mode: 'none' })
    expect(run).not.toHaveBeenCalled()
  })

  it('keeps the game running on exit and the fullscreen button mounted across run and stop', async () => {
    const { wrapper, surface, enterFullscreen, runtime, run } = mountPreview()
    const button = wrapper.get('[icon="enterFullScreen"]')
    await button.trigger('click')
    surface.vm.$emit('update:fullscreen', true)
    await flushPromises()
    await surface.props('onRun')()
    surface.vm.$emit('update:fullscreen', false)
    await flushPromises()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    expect(runtime.filesHash).toBe('files-hash')
    expect(run).toHaveBeenCalledOnce()
    expect(wrapper.get<HTMLElement>('.runner-host').element.style.display).toBe('')
    expect(wrapper.get('[icon="enterFullScreen"]').element).toBe(button.element)
    await button.trigger('click')
    expect(enterFullscreen).toHaveBeenCalledTimes(2)
    surface.vm.$emit('update:fullscreen', true)
    await surface.props('onStop')()
    await flushPromises()
    expect(runtime.running).toEqual({ mode: 'none' })
    expect(wrapper.get<HTMLElement>('.runner-host').element.style.display).toBe('')
    expect(wrapper.get('[icon="enterFullScreen"]').element).toBe(button.element)
  })

  it('puts the ruler away when disabled or when the game starts', async () => {
    const { wrapper, state, surface } = mountPreview()
    const toggle = () => wrapper.findComponent({ name: 'RulerToggle' })
    expect(toggle().exists()).toBe(false)
    state.rulerEnabled = true
    await flushPromises()
    await toggle().trigger('click')
    expect(toggle().props('active')).toBe(true)
    state.rulerEnabled = false
    await flushPromises()
    expect(toggle().exists()).toBe(false)
    state.rulerEnabled = true
    await flushPromises()
    expect(toggle().props('active')).toBe(false)
    await toggle().trigger('click')
    await surface.props('onRun')()
    await flushPromises()
    expect(toggle().props('active')).toBe(false)
  })

  it('emits a start for each run and rerun when the runner reports one, while still initializing', async () => {
    const { runtime, surface, run, toggleFullscreen } = mountPreview()
    const statesAtStart: RunningState[] = []
    const started = vi.fn(() => statesAtStart.push(runtime.running))
    runtime.on('didStart', started)
    let finishStartup!: (hash: string) => void
    run.mockImplementationOnce(function (this: RunnerStub) {
      this.$emit('start')
      return new Promise<string>((resolve) => (finishStartup = resolve))
    })
    const starting = surface.props('onRun')()
    await flushPromises()
    expect(started).toHaveBeenCalledTimes(1)
    await toggleFullscreen()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: true })
    finishStartup('files-hash')
    await starting
    expect(started).toHaveBeenCalledTimes(1)
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    expect(runtime.filesHash).toBe('files-hash')
    await toggleFullscreen()
    surface.vm.$emit('exit', 0)
    expect(started).toHaveBeenCalledTimes(1)
    await surface.props('onRerun')()
    expect(started).toHaveBeenCalledTimes(2)
    await surface.props('onStop')()
    await surface.props('onRun')()
    expect(started).toHaveBeenCalledTimes(3)
    expect(statesAtStart).toEqual(Array(3).fill({ mode: 'debug', initializing: true }))
  })

  it("delivers a run's start before its output and exit", async () => {
    const { runtime, surface, run } = mountPreview()
    const events: string[] = []
    runtime.on('didStart', () => events.push('start'))
    runtime.on('didAppendOutput', (output) => events.push(output.message))
    runtime.on('didExit', (code) => events.push(`exit ${code}`))
    run.mockImplementationOnce(async function (this: RunnerStub) {
      this.$emit('start')
      this.$emit('log', spxLog('printed while starting'))
      return 'files-hash'
    })
    await surface.props('onRun')()
    surface.vm.$emit('log', spxLog('printed later'))
    surface.vm.$emit('exit', 0)
    expect(events).toEqual(['start', 'printed while starting', 'printed later', 'exit 0'])
  })

  it('emits the start of a run that fails after the runner reported it', async () => {
    const { runtime, surface, run } = mountPreview()
    const started = vi.fn()
    runtime.on('didStart', started)
    const error = new Error('startup failed')
    run.mockImplementationOnce(async function (this: RunnerStub) {
      this.$emit('start')
      throw error
    })
    await expect(surface.props('onRun')()).rejects.toThrow(error)
    expect(started).toHaveBeenCalledTimes(1)
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false, initializingError: error })
  })

  it('does not emit a start for cancelled initialization', async () => {
    const { runtime, surface, run } = mountPreview()
    const started = vi.fn()
    runtime.on('didStart', started)
    run.mockRejectedValueOnce(new Cancelled('stop'))
    await expect(surface.props('onRun')()).rejects.toThrow(Cancelled)
    expect(started).not.toHaveBeenCalled()
  })

  it('preserves the startup error across fullscreen transitions until stopped', async () => {
    const { runtime, surface, run, toggleFullscreen } = mountPreview()
    const started = vi.fn()
    runtime.on('didStart', started)
    const error = new Error('startup failed')
    run.mockRejectedValueOnce(error)
    await expect(surface.props('onRun')()).rejects.toThrow(error)
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false, initializingError: error })
    await toggleFullscreen()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false, initializingError: error })
    expect(runtime.filesHash).toBeNull()
    expect(started).not.toHaveBeenCalled()
    await surface.props('onStop')()
    expect(runtime.running).toEqual({ mode: 'none' })
  })

  it('keeps the runtime preview open after exit, fullscreen transitions, and rerun until stopped', async () => {
    const { runtime, surface, run, stop, toggleFullscreen } = mountPreview()
    run.mockImplementationOnce(async () => {
      surface.vm.$emit('exit', 0)
      return 'files-hash'
    })
    await surface.props('onRun')()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    await toggleFullscreen()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    stop.mockImplementationOnce(async () => surface.vm.$emit('exit', 0))
    await surface.props('onRerun')()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    surface.vm.$emit('exit', 1)
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    await toggleFullscreen()
    expect(runtime.running).toEqual({ mode: 'debug', initializing: false })
    await surface.props('onStop')()
    expect(runtime.running).toEqual({ mode: 'none' })
  })
})
