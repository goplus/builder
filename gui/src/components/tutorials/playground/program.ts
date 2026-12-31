import { createTutorialFramework, type SpotlightOptions, type TutorialFrameworkHost } from '@xbuilder/tutorial'
import { Disposable } from '@/utils/disposable'
import { XGoExecutor, type XGoExitReason } from '@/utils/xgoexec'
import { ActionException, Cancelled, DefaultException, type Exception } from '@/utils/exception/base'
import { mainLessonFilePath, type PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { Copilot } from '@/components/copilot/copilot'
import type { GameEditorState } from '@/components/editor/game/editor-state'
import { RuntimeOutputKind } from '@/components/editor/game/editor-state/runtime'

export type PlaygroundLessonPresentationOptions = {
  buttonText: string | null
  signal: AbortSignal
}

export type PlaygroundLessonPresentation = {
  showPrelude(messages: string[], options: PlaygroundLessonPresentationOptions): Promise<void>
  showMessage(content: string, options: PlaygroundLessonPresentationOptions): Promise<void>
  showVideo(videoName: string, options: PlaygroundLessonPresentationOptions): Promise<void>
  revealSpotlight(target: string, tip: string, options: SpotlightOptions): Promise<void>
}

export type PlaygroundLessonCompletion = {
  feedback: string | null
}

export type PlaygroundLessonProgramOptions = {
  project: PlaygroundLessonProject
  editorState: GameEditorState
  copilot: Copilot
  presentation: PlaygroundLessonPresentation
  waitForHostReady(signal: AbortSignal): Promise<void>
  onStarted(signal: AbortSignal): Promise<void>
  formatWorkspace(): Promise<void>
  onCompleted(completion: PlaygroundLessonCompletion): void
  onFailed(error: Exception): void
}

/**
 * Runs one Lesson's XGo program, providing capabilities and forwarding editor and Copilot events.
 * Completion or failure disposes Program; the Session keeps the editor available afterwards.
 */
export class PlaygroundLessonProgram extends Disposable {
  private executor: XGoExecutor
  private lastError: Exception | null = null
  private executorStarted: Promise<void> | null = null

  constructor(private readonly options: PlaygroundLessonProgramOptions) {
    super()
    this.executor = new XGoExecutor({
      framework: createTutorialFramework(this.createHost()),
      onError: (phase, message) => {
        this.lastError = new DefaultException({
          en: `Lesson failed during ${phase}: ${message}`,
          zh: `本课程序在${phase}阶段失败：${message}`
        })
      },
      onExit: (reason) => this.handleExecutorExit(reason)
    })
    this.addDisposer(() => void this.executor.stop())
  }

  async start() {
    if (this.isDisposed) return
    if (this.executorStarted != null) throw new Error('Playground Lesson program has already started')

    const { project } = this.options
    try {
      this.executorStarted = this.executor.run({ [mainLessonFilePath]: project.lessonCode })
      this.installEventBridge()
      await this.executorStarted
    } catch (e) {
      if (this.isDisposed) return
      this.finishWithFailure(new ActionException(e, { en: 'Failed to start the lesson', zh: '无法开始这节课' }))
    }
  }

  private createHost(): TutorialFrameworkHost {
    const signal = this.getSignal()
    const { project, editorState, copilot, presentation, formatWorkspace } = this.options
    return {
      lifecycle: {
        waitForHostReady: () => {
          signal.throwIfAborted()
          return this.options.waitForHostReady(signal)
        },
        started: () => {
          signal.throwIfAborted()
          return this.options.onStarted(signal)
        }
      },
      lesson: {
        showPrelude: async (messages, buttonText) => {
          if (signal.aborted) throw new Cancelled(signal.reason)
          await presentation.showPrelude(messages, { buttonText, signal })
        },
        showMessage: async (content, buttonText) => {
          if (signal.aborted) throw new Cancelled(signal.reason)
          await presentation.showMessage(content, { buttonText, signal })
        },
        showVideo: async (videoName, buttonText) => {
          if (signal.aborted) throw new Cancelled(signal.reason)
          await presentation.showVideo(videoName, { buttonText, signal })
        },
        complete: async () => this.acceptCompletion(null),
        completeWith: async (content) => this.acceptCompletion(content)
      },
      editor: {
        codeEditor: {
          filterAPIs: (apis) => editorState.setAPIWhitelist(apis),
          formatWorkspace: () => formatWorkspace()
        },
        project: {
          getCode: (name) => {
            const sprite = project.project.sprites.find((sprite) => sprite.name === name)
            if (sprite == null) throw new Error(`Sprite ${name} not found`)
            return sprite.code
          },
          listSprites: () => project.project.sprites.map((sprite) => sprite.name)
        },
        ruler: {
          enable: () => editorState.setRulerEnabled(true),
          disable: () => editorState.setRulerEnabled(false)
        }
      },
      copilot: {
        generateText: (content) => copilot.generateTextResponse(content, signal),
        generateJSON: (content, schema) => copilot.generateJSONResponse(content, schema, signal)
      },
      spotlight: {
        reveal: (target, tip, options) => presentation.revealSpotlight(target, tip, options)
      }
    }
  }

  private installEventBridge() {
    const { editorState, copilot } = this.options
    const copilotSession = copilot.currentSession
    const runtime = editorState.runtime
    this.addDisposer(
      runtime.on('didAppendOutput', (output) => {
        if (output.kind === RuntimeOutputKind.Log) this.dispatchEvent('editor.runtime.log', { log: output.message })
      })
    )
    this.addDisposer(runtime.on('didExit', (code) => this.dispatchEvent('editor.runtime.exit', { code })))
    this.addDisposer(runtime.on('didStart', () => this.dispatchEvent('editor.runtime.start', null)))
    this.addDisposer(
      copilot.on('roundComplete', (round) => {
        if (copilot.currentSession === copilotSession) this.dispatchEvent('copilot.roundComplete', round)
      })
    )
  }

  private async dispatchEvent(name: string, payload: unknown) {
    try {
      await this.executorStarted
      if (this.isDisposed) return
      await this.executor.dispatchEvent(name, payload)
    } catch (error) {
      if (!this.isDisposed) console.warn('Failed to dispatch Lesson event', name, error)
    }
  }

  private acceptCompletion(feedback: string | null) {
    if (this.isDisposed) return
    this.dispose()
    this.options.onCompleted({ feedback })
  }

  private handleExecutorExit(reason: XGoExitReason) {
    if (this.isDisposed) return
    if (reason === 'completed') {
      this.finishWithFailure(
        new DefaultException({ en: 'Lesson ended without completion', zh: '这节课已停止运行，但尚未完成' })
      )
    } else {
      this.finishWithFailure(
        this.lastError ?? new DefaultException({ en: 'Lesson stopped with an error', zh: '这节课运行时发生错误' })
      )
    }
  }

  private finishWithFailure(error: Exception) {
    if (this.isDisposed) return
    this.dispose()
    this.options.onFailed(error)
  }
}
