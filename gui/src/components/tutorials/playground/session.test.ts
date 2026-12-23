import { nextTick, shallowReactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { XGoExecutorOptions } from '@/utils/xgoexec'
import { until } from '@/utils/utils'
import { createReadinessScope } from '@/utils/readiness'
import { ProgressReporter } from '@/utils/progress'
import { DefaultException } from '@/utils/exception'
import { Sprite } from '@/models/game/sprite'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { CodeEditor } from '@/components/editor/game/spx-code-editor'
import { type CopilotRound, type Topic } from '@/components/copilot/copilot'
import { Runtime, RuntimeOutputKind } from '@/components/editor/game/runtime'
import type { EditorState } from '@/components/editor/game/editor-state'
import type { Copilot } from '@/components/copilot/copilot'

import { getPlaygroundCopilotTopic } from './copilot-topic'
import type { PlaygroundLessonPresentationOptions } from './program'
import { PlaygroundLessonSession, type PlaygroundLessonSessionOptions } from './session'

const executorMocks = vi.hoisted(() => ({
  instances: [] as Array<{
    options: XGoExecutorOptions
    run: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    dispatchEvent: ReturnType<typeof vi.fn>
  }>
}))

vi.mock('@/utils/xgoexec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/xgoexec')>()
  return {
    ...actual,
    XGoExecutor: class {
      constructor(options: XGoExecutorOptions) {
        const instance = {
          options,
          run: vi.fn().mockResolvedValue(undefined),
          stop: vi.fn().mockResolvedValue(undefined),
          dispatchEvent: vi.fn().mockResolvedValue(undefined)
        }
        executorMocks.instances.push(instance)
        return instance
      }
    }
  }
})

function makeProject() {
  const project = new PlaygroundLessonProject()
  project.setMetadata({ displayName: 'Build a game' })
  project.config = {
    project: { type: 'spx', root: 'project' },
    inEditorPath: '/sprites/Bird/code',
    copilotContext: 'Help with this Lesson'
  }
  project.setLessonCode('onStart => { complete }')
  return project
}

function makeCopilot() {
  const session = {}
  let currentSession: object | null = null
  const roundCompleteListeners = new Set<(round: CopilotRound) => void>()
  return {
    session,
    controller: {
      get currentSession() {
        return currentSession
      },
      replaceSession(session: object) {
        currentSession = session
      },
      startSession: vi.fn(async (_topic: Topic) => {
        currentSession = session
      }),
      endCurrentSession: vi.fn(() => {
        currentSession = null
      }),
      on: vi.fn((_event: 'roundComplete', listener: (round: CopilotRound) => void) => {
        roundCompleteListeners.add(listener)
        return () => roundCompleteListeners.delete(listener)
      }),
      emitRoundComplete(round: CopilotRound) {
        roundCompleteListeners.forEach((listener) => listener(round))
      },
      generateTextResponse: vi.fn(),
      generateJSONResponse: vi.fn()
    }
  }
}

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  vi.unstubAllGlobals()
})

function makeHarness() {
  const project = makeProject()
  const editorRuntime = new Runtime(project.project)
  const editing = shallowReactive({ dirty: false, resetDirty: vi.fn() })
  editing.resetDirty.mockImplementation(() => (editing.dirty = false))
  const editorState = {
    runtime: editorRuntime,
    editing,
    dispose: vi.fn(),
    setAPIWhitelist: vi.fn(),
    setRulerEnabled: vi.fn()
  } as unknown as EditorState
  const { session, controller: copilot } = makeCopilot()
  const presentation = {
    showPrelude: vi.fn().mockResolvedValue(undefined),
    showVideo: vi.fn().mockResolvedValue(undefined),
    showMessage: vi.fn().mockResolvedValue(undefined),
    revealSpotlight: vi.fn().mockResolvedValue(undefined)
  }
  const formatWorkspace = vi.fn().mockResolvedValue(undefined)
  const readiness = createReadinessScope()
  const untilReady = vi.spyOn(readiness, 'untilReady').mockResolvedValue(undefined)
  const lessonSession = new PlaygroundLessonSession({
    project,
    context: { state: editorState, editing } as unknown as PlaygroundLessonSessionOptions['context'],
    copilot: copilot as unknown as Copilot,
    presentation,
    readiness,
    startReporter: new ProgressReporter(() => {})
  })
  const codeEditor = {
    formatWorkspace,
    dispose: vi.fn()
  } as unknown as CodeEditor
  lessonSession.setCodeEditor(codeEditor)
  const executor = executorMocks.instances.at(-1)!
  const harness = {
    project,
    editorRuntime,
    editing,
    editorState,
    session,
    copilot,
    executor,
    presentation,
    formatWorkspace,
    readiness,
    untilReady,
    codeEditor,
    lessonSession,
    getExecutorOptions: () => executor.options
  }
  cleanups.push(() => {
    lessonSession.dispose()
    editorState.dispose()
    editorRuntime.dispose()
    project.dispose()
  })
  return harness
}

describe('PlaygroundLessonSession', () => {
  beforeEach(() => {
    executorMocks.instances.length = 0
  })

  it('starts one Playground Copilot session and the main Lesson program', async () => {
    const harness = makeHarness()

    await harness.lessonSession.start()

    expect(harness.copilot.startSession).toHaveBeenCalledOnce()
    expect(harness.copilot.startSession).toHaveBeenCalledWith(
      getPlaygroundCopilotTopic({ title: 'Build a game', copilotContext: 'Help with this Lesson' })
    )
    expect(harness.executor.run).toHaveBeenCalledWith({
      [mainLessonFilePath]: 'onStart => { complete }'
    })
  })

  it('waits for editor readiness and startup rendering acknowledgments', async () => {
    const harness = makeHarness()
    harness.lessonSession.setCodeEditor(null)
    expect(harness.lessonSession.starting).toBe(true)
    let ready!: () => void
    harness.untilReady.mockImplementationOnce(() => new Promise<void>((resolve) => (ready = resolve)))
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    const acknowledged = vi.fn()
    const waiting = Promise.resolve(capabilities.lifecycle_waitForHostReady(null)).then(acknowledged)
    await Promise.resolve()
    expect(acknowledged).not.toHaveBeenCalled()
    expect(harness.untilReady).not.toHaveBeenCalled()
    harness.lessonSession.setCodeEditor(harness.codeEditor)
    await vi.waitFor(() => expect(harness.untilReady).toHaveBeenCalledOnce())
    ready()
    await waiting
    expect(acknowledged).toHaveBeenCalledOnce()
    expect(harness.lessonSession.starting).toBe(true)

    let rendered!: () => void
    harness.untilReady.mockImplementationOnce(() => new Promise<void>((resolve) => (rendered = resolve)))
    const rendering = Promise.resolve(capabilities.lifecycle_started(null)).then(acknowledged)
    await Promise.resolve()
    expect(acknowledged).toHaveBeenCalledOnce()
    rendered()
    await rendering
    expect(acknowledged).toHaveBeenCalledTimes(2)
    expect(harness.lessonSession.starting).toBe(false)
  })

  it.each(['lifecycle_waitForHostReady', 'lifecycle_started'])(
    'cancels %s on disposal and rejects obsolete lifecycle calls',
    async (name) => {
      const harness = makeHarness()
      harness.untilReady.mockImplementation((signal?: AbortSignal) => until(() => false, signal))
      const capability = harness.getExecutorOptions().framework!.capabilities[name]
      const waiting = Promise.resolve(capability(null))
      const cancelled = expect(waiting).rejects.toThrow('cancelled')
      harness.lessonSession.dispose()
      await cancelled
      expect(() => capability(null)).toThrow('cancelled')
    }
  )

  it('forwards API references unchanged, including unknown presets', async () => {
    const harness = makeHarness()
    await harness.lessonSession.start()
    const filterAPIs = harness.getExecutorOptions().framework!.capabilities.editor_codeEditor_filterAPIs
    const apis = ['xgo:preset/spx?Sprite.stepTo#0', 'xgo:preset/unknown?Sprite.turn']

    await filterAPIs({ apis })
    expect(harness.editorState.setAPIWhitelist).toHaveBeenLastCalledWith(apis)

    await filterAPIs({ apis: [] })
    expect(harness.editorState.setAPIWhitelist).toHaveBeenLastCalledWith([])
  })

  it('observes new starts without replaying the runtime already running at subscription', async () => {
    const harness = makeHarness()
    harness.editorRuntime.setRunning({ mode: 'debug', initializing: false }, 'files-hash')
    await harness.lessonSession.start()
    await nextTick()
    expect(harness.executor.dispatchEvent).not.toHaveBeenCalled()
    harness.editorRuntime.emit('didStart')
    await vi.waitFor(() => expect(harness.executor.dispatchEvent.mock.calls).toEqual([['editor.runtime.start', null]]))
  })

  it('forwards editor and Copilot events in source order', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      queueMicrotask(() => callback(performance.now()))
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const harness = makeHarness()
    await harness.lessonSession.start()

    harness.editorRuntime.emit('didStart')

    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 1, message: 'first' })
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Error, time: 2, message: 'ignored' })
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 3, message: 'second' })
    harness.editorRuntime.emit('didExit', 0)
    harness.copilot.emitRoundComplete({ userMessage: 'help', resultMessages: ['done'] })

    await vi.waitFor(() => expect(harness.executor.dispatchEvent).toHaveBeenCalledTimes(5))
    expect(harness.executor.dispatchEvent.mock.calls).toEqual([
      ['editor.runtime.start', null],
      ['editor.runtime.log', { log: 'first' }],
      ['editor.runtime.log', { log: 'second' }],
      ['editor.runtime.exit', { code: 0 }],
      [
        'copilot.roundComplete',
        {
          userMessage: 'help',
          resultMessages: ['done']
        }
      ]
    ])
    vi.unstubAllGlobals()
  })

  it('forwards a burst and immediate exit once in append order without flushing the UI', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const harness = makeHarness()
    await harness.lessonSession.start()
    const count = Runtime.defaultMaxOutputs + 100
    const expected: unknown[][] = []
    for (let i = 0; i < count; i++) {
      const message = `log-${i}`
      harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: i, message })
      expected.push(['editor.runtime.log', { log: message }])
    }
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Error, time: count, message: 'ignored' })
    harness.editorRuntime.emit('didExit', 0)
    expected.push(['editor.runtime.exit', { code: 0 }])
    harness.editorRuntime.clearOutputs()
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: count + 1, message: 'after-clear' })
    expected.push(['editor.runtime.log', { log: 'after-clear' }])

    await vi.waitFor(() => expect(harness.executor.dispatchEvent.mock.calls).toEqual(expected))
    expect(harness.editorRuntime.outputSnapshot).toEqual([])
  })

  it('preserves rapid starts and buffers events in source order until executor startup', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const harness = makeHarness()
    let finishStartup!: () => void
    harness.executor.run.mockImplementationOnce(() => new Promise<void>((resolve) => (finishStartup = resolve)))
    const starting = harness.lessonSession.start()
    await vi.waitFor(() => expect(harness.executor.run).toHaveBeenCalledOnce())
    harness.editorRuntime.emit('didStart')
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 1, message: 'first' })
    harness.editorRuntime.emit('didExit', 0)
    harness.editorRuntime.emit('didStart')
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 2, message: 'second' })
    harness.editorRuntime.emit('didExit', 1)
    expect(harness.executor.dispatchEvent).not.toHaveBeenCalled()

    finishStartup()
    await starting
    await vi.waitFor(() =>
      expect(harness.executor.dispatchEvent.mock.calls).toEqual([
        ['editor.runtime.start', null],
        ['editor.runtime.log', { log: 'first' }],
        ['editor.runtime.exit', { code: 0 }],
        ['editor.runtime.start', null],
        ['editor.runtime.log', { log: 'second' }],
        ['editor.runtime.exit', { code: 1 }]
      ])
    )
  })

  it('forwards events only to the replacement session', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const harness = makeHarness()
    let finishStartup!: () => void
    harness.executor.run.mockImplementationOnce(() => new Promise<void>((resolve) => (finishStartup = resolve)))
    const starting = harness.lessonSession.start()
    await vi.waitFor(() => expect(harness.executor.run).toHaveBeenCalledOnce())
    harness.editorRuntime.emit('didStart')
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 1, message: 'stale' })
    harness.lessonSession.dispose()
    const replacement = new PlaygroundLessonSession({
      project: harness.project,
      context: harness.lessonSession.context,
      copilot: harness.copilot as unknown as Copilot,
      presentation: harness.presentation,
      readiness: harness.readiness,
      startReporter: new ProgressReporter(() => {})
    })
    replacement.setCodeEditor(harness.codeEditor)
    cleanups.push(() => replacement.dispose())
    const executor = executorMocks.instances.at(-1)!
    await replacement.start()
    finishStartup()
    await starting
    harness.editorRuntime.emit('didStart')
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 2, message: 'new' })
    harness.editorRuntime.emit('didExit', 0)
    await vi.waitFor(() =>
      expect(executor.dispatchEvent.mock.calls).toEqual([
        ['editor.runtime.start', null],
        ['editor.runtime.log', { log: 'new' }],
        ['editor.runtime.exit', { code: 0 }]
      ])
    )
    expect(harness.executor.dispatchEvent).not.toHaveBeenCalled()
  })

  it('drops events waiting for startup when the session is disposed', async () => {
    const harness = makeHarness()
    let finishStartup!: () => void
    harness.executor.run.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishStartup = resolve
        })
    )
    const failed = vi.fn()
    harness.lessonSession.on('failed', failed)
    const starting = harness.lessonSession.start()
    await vi.waitFor(() => expect(harness.executor.run).toHaveBeenCalledOnce())
    harness.editorRuntime.emit('didExit', 0)
    harness.lessonSession.dispose()
    finishStartup()
    await starting
    expect(harness.executor.dispatchEvent).not.toHaveBeenCalled()
    expect(failed).not.toHaveBeenCalled()
  })

  it.each(['completion', 'failure'] as const)('drops queued and future events after program %s', async (outcome) => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const harness = makeHarness()
    let finishStartup!: () => void
    harness.executor.run.mockImplementationOnce(() => new Promise<void>((resolve) => (finishStartup = resolve)))
    const starting = harness.lessonSession.start()
    await vi.waitFor(() => expect(harness.executor.run).toHaveBeenCalledOnce())
    harness.editorRuntime.emit('didStart')
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 1, message: 'queued' })
    harness.editorRuntime.emit('didExit', 0)
    if (outcome === 'completion') {
      await harness.getExecutorOptions().framework!.capabilities.lesson_complete(null)
    } else {
      harness.getExecutorOptions().onExit('error')
    }
    finishStartup()
    await starting
    harness.editorRuntime.emit('didStart')
    harness.editorRuntime.addOutput({ kind: RuntimeOutputKind.Log, time: 2, message: 'after-disposal' })
    harness.editorRuntime.emit('didExit', 0)
    await Promise.resolve()
    expect(harness.executor.dispatchEvent).not.toHaveBeenCalled()
    expect(harness.executor.stop).toHaveBeenCalledOnce()
  })

  it('provides Copilot generation without adding a learner round', async () => {
    const harness = makeHarness()
    await harness.lessonSession.start()
    harness.copilot.generateTextResponse.mockResolvedValueOnce('Great work')
    harness.copilot.generateJSONResponse.mockResolvedValueOnce({ complete: true })

    const capabilities = harness.getExecutorOptions().framework?.capabilities
    const generateText = capabilities?.copilot_generateText
    const generateJSON = capabilities?.copilot_generateJSON
    if (generateText == null || generateJSON == null) throw new Error('Copilot capabilities not found')

    await expect(generateText({ content: 'Give feedback' })).resolves.toBe('Great work')
    await expect(generateJSON({ content: 'Is the goal complete?', schema: { type: 'object' } })).resolves.toEqual({
      complete: true
    })
    expect(harness.copilot.generateTextResponse).toHaveBeenCalledWith('Give feedback', expect.any(AbortSignal))
    expect(harness.copilot.generateJSONResponse).toHaveBeenCalledWith(
      'Is the goal complete?',
      { type: 'object' },
      expect.any(AbortSignal)
    )
  })

  it('keeps the program running when a Copilot generation fails', async () => {
    const harness = makeHarness()
    const failed = vi.fn()
    const completed = vi.fn()
    harness.lessonSession.on('failed', failed)
    harness.lessonSession.on('completed', completed)
    await harness.lessonSession.start()
    harness.copilot.generateTextResponse.mockRejectedValueOnce(new Error('quota exceeded'))
    const { copilot_generateText: generateText, lesson_completeWith: completeWith } =
      harness.getExecutorOptions().framework?.capabilities ?? {}
    if (generateText == null || completeWith == null) throw new Error('capabilities not found')

    // The real executor also reports the rejection through onError.
    await expect(generateText({ content: 'Give feedback' })).rejects.toThrow('quota exceeded')
    harness.getExecutorOptions().onError('capability', 'quota exceeded')
    await completeWith({ content: 'Well done!' })

    expect(failed).not.toHaveBeenCalled()
    expect(completed).toHaveBeenCalledWith({ feedback: 'Well done!' })
  })

  it('disposes the program on completion while retaining the editor and Copilot session', async () => {
    const harness = makeHarness()
    const completed = vi.fn()
    harness.lessonSession.on('completed', completed)
    await harness.lessonSession.start()
    const completeWith = harness.getExecutorOptions().framework?.capabilities.lesson_completeWith
    if (completeWith == null) throw new Error('lesson_completeWith capability not found')

    await completeWith({ content: 'Nice work' })

    expect(completed).toHaveBeenCalledWith({ feedback: 'Nice work' })
    expect(harness.lessonSession.isDisposed).toBe(false)
    expect(harness.editorState.dispose).not.toHaveBeenCalled()
    expect(harness.executor.stop).toHaveBeenCalledOnce()
    expect(harness.copilot.endCurrentSession).not.toHaveBeenCalled()

    harness.lessonSession.dispose()

    expect(harness.executor.stop).toHaveBeenCalledOnce()
    expect(harness.copilot.endCurrentSession).toHaveBeenCalledOnce()
  })

  it('forwards Spotlight requests to the lesson presentation', async () => {
    const harness = makeHarness()
    const reveal = harness.getExecutorOptions().framework?.capabilities.spotlight_reveal
    if (reveal == null) throw new Error('spotlight_reveal capability not found')

    await reveal({ target: 'api-references', tip: 'Use this block.', options: { mask: true, duration: 0 } })

    expect(harness.presentation.revealSpotlight).toHaveBeenCalledWith('api-references', 'Use this block.', {
      mask: true,
      duration: 0
    })
  })

  it('updates ruler availability on the editor state', async () => {
    const harness = makeHarness()
    const { editor_ruler_disable: disable, editor_ruler_enable: enable } =
      harness.getExecutorOptions().framework?.capabilities ?? {}
    if (enable == null || disable == null) throw new Error('ruler capabilities not found')

    await enable(null)
    expect(harness.editorState.setRulerEnabled).toHaveBeenLastCalledWith(true)
    await disable(null)
    expect(harness.editorState.setRulerEnabled).toHaveBeenLastCalledWith(false)
  })

  it('disposes the program on failure without disposing the session', async () => {
    const harness = makeHarness()
    const failed = vi.fn()
    harness.lessonSession.on('failed', failed)
    await harness.lessonSession.start()

    harness.getExecutorOptions().onExit?.('error')

    await vi.waitFor(() =>
      expect(failed).toHaveBeenCalledWith(
        new DefaultException({ en: 'Lesson stopped with an error', zh: '这节课运行时发生错误' })
      )
    )
    expect(harness.executor.stop).toHaveBeenCalledOnce()
    expect(harness.lessonSession.isDisposed).toBe(false)

    harness.lessonSession.dispose()

    expect(harness.executor.stop).toHaveBeenCalledOnce()
  })
  it('reads the current session project and discovers learner-created sprites', async () => {
    const harness = makeHarness()
    const sprite = new Sprite('Lita')
    sprite.setCode('step 100')
    harness.project.project.addSprite(sprite)
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    expect(capabilities.editor_project_getCode({ sprite: 'Lita' })).toBe('step 100')
    sprite.setCode('stepTo Mushroom')
    expect(capabilities.editor_project_getCode({ sprite: 'Lita' })).toBe('stepTo Mushroom')
    harness.project.project.addSprite(new Sprite('Mushroom'))
    expect(capabilities.editor_project_listSprites(null)).toEqual(['Lita', 'Mushroom'])
    expect(() => capabilities.editor_project_getCode({ sprite: 'Missing' })).toThrow('Sprite Missing not found')
  })

  it('waits for workspace formatting', async () => {
    const harness = makeHarness()
    let finish!: () => void
    harness.formatWorkspace.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const formatted = vi.fn()
    const call = harness.getExecutorOptions().framework!.capabilities.editor_codeEditor_formatWorkspace(null)
    void Promise.resolve(call).then(formatted)
    await Promise.resolve()
    expect(formatted).not.toHaveBeenCalled()
    finish()
    await call
    expect(formatted).toHaveBeenCalledOnce()
  })

  it('forwards presentation pages and explicit action labels', async () => {
    const harness = makeHarness()
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    await capabilities.lesson_showPrelude({ messages: ['First', 'Second'], buttonText: 'Next' })
    await capabilities.lesson_showMessage({ content: 'Hint', buttonText: 'Continue reading' })
    await capabilities.lesson_showVideo({ videoName: 'intro', buttonText: 'Start' })
    expect(harness.presentation.showPrelude).toHaveBeenCalledWith(['First', 'Second'], {
      buttonText: 'Next',
      signal: expect.any(AbortSignal)
    })
    expect(harness.presentation.showMessage).toHaveBeenCalledWith('Hint', {
      buttonText: 'Continue reading',
      signal: expect.any(AbortSignal)
    })
    expect(harness.presentation.showVideo).toHaveBeenCalledWith('intro', {
      buttonText: 'Start',
      signal: expect.any(AbortSignal)
    })
  })

  it('opens overlapping presentations directly and cancels them at completion', async () => {
    const harness = makeHarness()
    harness.presentation.showPrelude.mockImplementationOnce(
      (_content: unknown, { signal }: PlaygroundLessonPresentationOptions) =>
        new Promise<void>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
        )
    )
    harness.presentation.showMessage.mockImplementationOnce(
      (_content: unknown, { signal }: PlaygroundLessonPresentationOptions) =>
        new Promise<void>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
        )
    )
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    const prelude = capabilities.lesson_showPrelude({ messages: ['Opening'], buttonText: null })
    const message = capabilities.lesson_showMessage({ content: 'Hint', buttonText: null })
    expect(harness.presentation.showPrelude).toHaveBeenCalledOnce()
    expect(harness.presentation.showMessage).toHaveBeenCalledOnce()
    const cancelled = Promise.allSettled([prelude, message])
    await capabilities.lesson_complete(null)
    expect((await cancelled).map((result) => result.status)).toEqual(['rejected', 'rejected'])
    await expect(capabilities.lesson_showVideo({ videoName: 'step-to', buttonText: null })).rejects.toThrow('cancelled')
    expect(harness.presentation.showVideo).not.toHaveBeenCalled()
  })

  it('delegates named videos and settles active presentation when disposed', async () => {
    const harness = makeHarness()
    harness.presentation.showVideo.mockImplementationOnce(
      (_name: string, { signal }: PlaygroundLessonPresentationOptions) =>
        new Promise<void>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
        )
    )
    const call = harness
      .getExecutorOptions()
      .framework!.capabilities.lesson_showVideo({ videoName: 'step-to', buttonText: null })
    expect(harness.presentation.showVideo).toHaveBeenCalledWith('step-to', {
      buttonText: null,
      signal: expect.any(AbortSignal)
    })
    const cancelled = expect(call).rejects.toThrow('cancelled')
    harness.lessonSession.dispose()
    await cancelled
  })

  it('preserves accepted completion when the executor exits with a later error', async () => {
    const harness = makeHarness()
    const completed = vi.fn()
    const failed = vi.fn()
    harness.lessonSession.on('completed', completed)
    harness.lessonSession.on('failed', failed)
    await harness.getExecutorOptions().framework!.capabilities.lesson_completeWith({ content: 'Done' })
    harness.getExecutorOptions().onError?.('runtime', 'Presentation cancelled')
    harness.getExecutorOptions().onExit?.('error')
    expect(completed).toHaveBeenCalledWith({ feedback: 'Done' })
    expect(failed).not.toHaveBeenCalled()
  })

  it('keeps the first completion and stops event forwarding', async () => {
    const harness = makeHarness()
    await harness.lessonSession.start()
    const completed = vi.fn()
    harness.lessonSession.on('completed', completed)
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    await capabilities.lesson_completeWith({ content: 'First' })
    await capabilities.lesson_completeWith({ content: 'Second' })
    harness.editorRuntime.emit('didExit', 0)
    await nextTick()
    await Promise.resolve()
    harness.getExecutorOptions().onExit?.('completed')
    harness.getExecutorOptions().onExit?.('completed')
    expect(completed).toHaveBeenCalledExactlyOnceWith({ feedback: 'First' })
    expect(harness.executor.dispatchEvent).not.toHaveBeenCalled()
  })

  it('cancels generation immediately on completion', async () => {
    const harness = makeHarness()
    harness.copilot.generateTextResponse.mockImplementationOnce(
      (_content: string, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
        )
    )
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    const text = capabilities.copilot_generateText({ content: 'Text' })
    const cancelled = expect(text).rejects.toThrow('cancelled')
    await capabilities.lesson_complete(null)
    await cancelled
    expect(harness.lessonSession.isDisposed).toBe(false)
  })

  it('retains API and ruler state after completion and borrows the editor and project', async () => {
    const harness = makeHarness()
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    await capabilities.editor_codeEditor_filterAPIs({ apis: ['xgo:preset/spx?Sprite.stepTo'] })
    await capabilities.editor_ruler_enable(null)
    await capabilities.lesson_complete(null)
    expect(harness.editorState.setAPIWhitelist).toHaveBeenLastCalledWith(['xgo:preset/spx?Sprite.stepTo'])
    expect(harness.editorState.setRulerEnabled).toHaveBeenLastCalledWith(true)
    harness.lessonSession.dispose()
    harness.lessonSession.dispose()
    expect(harness.lessonSession.codeEditor).toBeNull()
    expect(harness.codeEditor.dispose).not.toHaveBeenCalled()
    expect(harness.editorState.dispose).not.toHaveBeenCalled()
    expect(harness.project.isDisposed).toBe(false)
    expect(harness.executor.stop).toHaveBeenCalledOnce()
  })

  it('cleans up disposal during Copilot startup without starting the executor', async () => {
    const harness = makeHarness()
    let finish!: () => void
    const startSession = harness.copilot.startSession.getMockImplementation()!
    harness.copilot.startSession.mockImplementationOnce(async (topic) => {
      await startSession(topic)
      await new Promise<void>((resolve) => {
        finish = resolve
      })
    })
    const starting = harness.lessonSession.start()
    harness.lessonSession.dispose()
    await Promise.resolve()
    finish()
    await starting
    expect(harness.copilot.endCurrentSession).toHaveBeenCalledOnce()
    expect(harness.executor.run).not.toHaveBeenCalled()
  })

  it('reports Copilot startup failure once without running the program', async () => {
    const harness = makeHarness()
    harness.copilot.startSession.mockRejectedValueOnce(new Error('Copilot unavailable'))
    const failed = vi.fn()
    harness.lessonSession.on('failed', failed)
    await expect(harness.lessonSession.start()).resolves.toBeUndefined()
    expect(failed).toHaveBeenCalledOnce()
    expect(harness.lessonSession.error).toBe(failed.mock.calls[0][0])
    expect(harness.executor.run).not.toHaveBeenCalled()
    expect(harness.executor.stop).not.toHaveBeenCalled()
    expect(harness.lessonSession.isDisposed).toBe(false)
    harness.lessonSession.dispose()
  })

  it('retains a replacement Copilot session when the lesson session is disposed', async () => {
    const harness = makeHarness()
    await harness.lessonSession.start()
    const replacement = {}
    harness.copilot.replaceSession(replacement)

    harness.lessonSession.dispose()

    expect(harness.copilot.currentSession).toBe(replacement)
    expect(harness.copilot.endCurrentSession).not.toHaveBeenCalled()
    expect(harness.editorState.dispose).not.toHaveBeenCalled()
  })

  it('reports executor startup failure once through the session event', async () => {
    const harness = makeHarness()
    harness.executor.run.mockRejectedValueOnce(new Error('Build failed'))
    const failed = vi.fn()
    harness.lessonSession.on('failed', failed)
    await expect(harness.lessonSession.start()).resolves.toBeUndefined()
    expect(failed).toHaveBeenCalledOnce()
    expect(harness.lessonSession.error).toBe(failed.mock.calls[0][0])
  })

  it('resolves startup when completion stops the executor during onStart', async () => {
    const harness = makeHarness()
    const completed = vi.fn()
    const failed = vi.fn()
    harness.lessonSession.on('completed', completed)
    harness.lessonSession.on('failed', failed)
    harness.executor.run.mockImplementationOnce(async () => {
      await harness.getExecutorOptions().framework!.capabilities.lesson_complete(null)
      throw new Error('XGo executor exited: stopped')
    })
    await expect(harness.lessonSession.start()).resolves.toBeUndefined()
    expect(completed).toHaveBeenCalledExactlyOnceWith({ feedback: null })
    expect(failed).not.toHaveBeenCalled()
  })

  it('rejects repeated session startup without replacing Copilot', async () => {
    const harness = makeHarness()
    await harness.lessonSession.start()
    await expect(harness.lessonSession.start()).rejects.toThrow('already started')
    expect(harness.copilot.startSession).toHaveBeenCalledOnce()
    expect(harness.executor.run).toHaveBeenCalledOnce()
  })

  it('does not run a disposed program', async () => {
    const harness = makeHarness()
    harness.lessonSession.dispose()
    await harness.lessonSession.start()
    expect(harness.copilot.startSession).not.toHaveBeenCalled()
    expect(harness.executor.run).not.toHaveBeenCalled()
  })

  it('reports project changes made after startup finished', async () => {
    const harness = makeHarness()
    const progressed = vi.fn()
    harness.lessonSession.on('progressed', progressed)
    await harness.lessonSession.start()
    harness.editing.dirty = true
    await nextTick()
    expect(progressed).not.toHaveBeenCalled()

    await harness.getExecutorOptions().framework!.capabilities.lifecycle_started(null)
    expect(harness.lessonSession.starting).toBe(false)
    expect(harness.editing.resetDirty).toHaveBeenCalledOnce()
    await nextTick()
    expect(progressed).not.toHaveBeenCalled()

    harness.editing.dirty = true
    await nextTick()
    expect(progressed).toHaveBeenCalledOnce()
  })

  it('keeps project changes when the lesson completes after startup', async () => {
    const harness = makeHarness()
    await harness.lessonSession.start()
    const capabilities = harness.getExecutorOptions().framework!.capabilities
    await capabilities.lifecycle_started(null)
    harness.editing.dirty = true

    await capabilities.lesson_complete(null)

    expect(harness.editing.resetDirty).toHaveBeenCalledOnce()
    expect(harness.editing.dirty).toBe(true)
  })

  it('stops reporting project changes once disposed', async () => {
    const harness = makeHarness()
    const progressed = vi.fn()
    harness.lessonSession.on('progressed', progressed)
    await harness.lessonSession.start()
    await harness.getExecutorOptions().framework!.capabilities.lifecycle_started(null)

    harness.lessonSession.dispose()
    harness.editing.dirty = true
    await nextTick()

    expect(progressed).not.toHaveBeenCalled()
  })
})
