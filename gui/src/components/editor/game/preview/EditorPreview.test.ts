import { flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Cancelled } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import { DiagnosticSeverity, type WorkspaceDiagnostics } from '@/components/xgo-code-editor/common'
import type { SpxLog } from '@/components/project/game/runner/spx-log'
import { Runtime, type RunningState } from '../runtime'
import EditorPreview from './EditorPreview.vue'

const { useEditorCtx, useCodeEditor, useConfirmDialog } = vi.hoisted(() => ({
  useEditorCtx: vi.fn(),
  useCodeEditor: vi.fn(),
  useConfirmDialog: vi.fn()
}))
vi.mock('../EditorContextProvider.vue', () => ({ useEditorCtx }))
vi.mock('@/utils/i18n', () => ({ useI18n: () => ({ t: (msg: { en: string }) => msg.en }) }))
vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ user: null, username: null }) }))
vi.mock('@/utils/network', async () => {
  const { ref } = await import('vue')
  return { useNetwork: () => ({ isOnline: ref(true) }) }
})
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
  useConfirmDialog
}))
vi.mock('@/components/project/game', () => ({ usePublishProject: () => vi.fn() }))
vi.mock('../spx-code-editor', () => ({
  useCodeEditor,
  DiagnosticSeverity: { Error: 'error' },
  textDocumentId2CodeFileName: () => ({ en: 'Stage', zh: '舞台' }),
  getInvalidMonitors: async () => []
}))
vi.mock('./stage-viewer/StageViewer.vue', () => ({ default: { template: '<div />' } }))

const disposers: Array<() => void> = []
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()))

type RunnerStub = { $emit(event: string, ...args: unknown[]): void }

function spxLog(msg: string): SpxLog {
  return { level: 'INFO', time: '2026-11-12T00:00:00Z', msg, function: 'main', file: 'main.spx', line: 1 }
}

function mountPreview(simpleMode = false) {
  const project = new GameProject()
  const runtime = new Runtime(project)
  useEditorCtx.mockReturnValue({ project, state: { runtime } })
  const diagnosticWorkspace = vi.fn<(signal?: AbortSignal) => Promise<WorkspaceDiagnostics>>(async () => ({
    items: []
  }))
  const revealDiagnostics = vi.fn()
  const getAttachedUI = vi.fn(() => ({ revealDiagnostics }))
  useCodeEditor.mockReturnValue({ diagnosticWorkspace, getAttachedUI })
  const confirm = vi.fn(async () => {})
  useConfirmDialog.mockReturnValue(confirm)
  const run = vi.fn(async function (this: RunnerStub) {
    this.$emit('start')
    return 'files-hash'
  })
  const stop = vi.fn(async () => {})
  const wrapper = shallowMount(EditorPreview, {
    props: { simpleMode },
    global: {
      directives: { radar: {} },
      mocks: { $t: (msg: { en: string }) => msg.en },
      renderStubDefaultSlot: true,
      stubs: {
        ProjectRunnerSurface: {
          name: 'ProjectRunnerSurface',
          props: ['onRun', 'onRerun', 'onStop'],
          template: '<div />',
          methods: {
            run,
            stop,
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
  return {
    project,
    runtime,
    surface,
    run,
    stop,
    toggleFullscreen,
    diagnosticWorkspace,
    revealDiagnostics,
    getAttachedUI,
    confirm
  }
}

describe('Simple Mode diagnostics before execution', () => {
  it('reveals diagnostics immediately and checks the code after queued edits finish', async () => {
    const { project, surface, run, diagnosticWorkspace, revealDiagnostics } = mountPreview(true)
    let finishEdit!: () => void
    const edit = project.mutex.runExclusive(async () => {
      await new Promise<void>((resolve) => (finishEdit = resolve))
      project.stage.setCode('step')
    })
    await flushPromises()
    diagnosticWorkspace.mockImplementation(async () => {
      expect(project.stage.code).toBe('step')
      return { items: [] }
    })
    const starting = surface.props('onRun')()
    expect(revealDiagnostics).toHaveBeenCalledTimes(1)
    await flushPromises()
    expect(diagnosticWorkspace).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
    finishEdit()
    await edit
    await starting
    expect(diagnosticWorkspace).toHaveBeenCalledTimes(1)
    expect(revealDiagnostics.mock.invocationCallOrder[0]).toBeLessThan(diagnosticWorkspace.mock.invocationCallOrder[0])
    expect(run).toHaveBeenCalledTimes(1)
  })

  it.each(['onRun', 'onRerun'])('keeps diagnostics revealed when the user declines %s', async (handler) => {
    const { surface, run, diagnosticWorkspace, revealDiagnostics, confirm } = mountPreview(true)
    diagnosticWorkspace.mockResolvedValue({
      items: [
        {
          textDocument: { uri: 'file:///main.spx' },
          diagnostics: [
            {
              range: { start: { line: 1, column: 1 }, end: { line: 1, column: 5 } },
              severity: DiagnosticSeverity.Error,
              message: 'not enough arguments in call to step'
            }
          ]
        }
      ]
    })
    confirm.mockRejectedValue(new Cancelled('declined'))
    await expect(surface.props(handler)()).rejects.toThrow(Cancelled)
    expect(revealDiagnostics).toHaveBeenCalledTimes(1)
    expect(diagnosticWorkspace).toHaveBeenCalledTimes(1)
    expect(revealDiagnostics.mock.invocationCallOrder[0]).toBeLessThan(diagnosticWorkspace.mock.invocationCallOrder[0])
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(run).not.toHaveBeenCalled()
  })

  it('checks current code again before a Simple Mode rerun', async () => {
    const { surface, run, diagnosticWorkspace, revealDiagnostics } = mountPreview(true)
    await surface.props('onRun')()
    await surface.props('onRerun')()
    expect(revealDiagnostics).toHaveBeenCalledTimes(2)
    expect(diagnosticWorkspace).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('preserves Normal Mode checks without invoking the new UI hook or checking reruns', async () => {
    const { project, surface, diagnosticWorkspace, getAttachedUI, revealDiagnostics } = mountPreview()
    const drain = vi.spyOn(project.mutex, 'runExclusive')
    await surface.props('onRun')()
    expect(diagnosticWorkspace).toHaveBeenCalledTimes(1)
    await surface.props('onRerun')()
    expect(diagnosticWorkspace).toHaveBeenCalledTimes(1)
    expect(getAttachedUI).not.toHaveBeenCalled()
    expect(revealDiagnostics).not.toHaveBeenCalled()
    expect(drain).not.toHaveBeenCalled()
  })
})

describe('Editor Preview execution lifecycle', () => {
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

  it('keeps the runtime preview open after startup failure until stopped', async () => {
    const { runtime, surface, run } = mountPreview()
    const started = vi.fn()
    runtime.on('didStart', started)
    const error = new Error('startup failed')
    run.mockRejectedValueOnce(error)
    await expect(surface.props('onRun')()).rejects.toThrow(error)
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
