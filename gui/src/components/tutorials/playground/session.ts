import { ref, shallowRef, watch } from 'vue'
import Emitter from '@/utils/emitter'
import { ActionException, capture, type Exception } from '@/utils/exception'
import type { ReadinessScope } from '@/utils/readiness'
import type { ProgressReporter } from '@/utils/progress'
import { untilNotNull } from '@/utils/utils'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { Copilot, Session as CopilotSession } from '@/components/copilot/copilot'
import type { EditorState, GameEditorContext } from '@/components/editor/game/editor-state'
import type { CodeEditor } from '@/components/editor/game/spx-code-editor'

import { PlaygroundLessonProgram, type PlaygroundLessonCompletion, type PlaygroundLessonPresentation } from './program'
import { getPlaygroundCopilotTopic } from './copilot-topic'

export type PlaygroundLessonSessionOptions = {
  project: PlaygroundLessonProject
  context: GameEditorContext
  copilot: Copilot
  presentation: PlaygroundLessonPresentation
  readiness: ReadinessScope
  /** Reports Lesson startup through the first configuration rendering. */
  startReporter: ProgressReporter
}

/**
 * Holds the Lesson's editor session, including UI state, Copilot session and Program.
 * It remains available for editing after Program completes, and is disposed on Lesson leave.
 */
export class PlaygroundLessonSession extends Emitter<{
  /** The learner project changed after startup finished, even if changed back. */
  progressed: void
  completed: PlaygroundLessonCompletion
  failed: Exception
}> {
  readonly project: PlaygroundLessonProject
  get editorState(): EditorState {
    return this.context.state
  }
  readonly context: GameEditorContext
  private readonly copilot: Copilot
  private readonly program: PlaygroundLessonProgram
  private copilotSession: CopilotSession | null = null
  private started = false
  private startingRef = ref(true)
  private codeEditorRef = shallowRef<CodeEditor | null>(null)
  private errorRef = shallowRef<Exception | null>(null)

  /** Remains true until Host readiness and initial configuration rendering finish. */
  get starting() {
    return this.startingRef.value
  }

  /** Borrowed from CodeEditorProvider; the Session does not dispose it. */
  get codeEditor() {
    return this.codeEditorRef.value
  }

  setCodeEditor(editor: CodeEditor | null) {
    this.codeEditorRef.value = editor
  }

  /** Session startup or Program failure; used to present the Lesson restart action. */
  get error() {
    return this.errorRef.value
  }

  constructor(private readonly options: PlaygroundLessonSessionOptions) {
    super()
    this.project = options.project
    this.context = options.context
    this.copilot = options.copilot
    this.addDisposer(() => {
      this.codeEditorRef.value = null
      if (this.copilotSession != null && this.copilot.currentSession === this.copilotSession)
        this.copilot.endCurrentSession()
    })
    this.program = new PlaygroundLessonProgram({
      project: this.project,
      editorState: this.editorState,
      copilot: this.copilot,
      presentation: options.presentation,
      waitForHostReady: async (signal) => {
        await untilNotNull(this.codeEditorRef, signal)
        await options.readiness.untilReady(signal)
      },
      onStarted: (signal) => this.finishStarting(signal),
      formatWorkspace: async () => {
        if (this.codeEditor == null) throw new Error('Lesson Code Editor is not ready')
        await this.codeEditor.formatWorkspace()
      },
      onCompleted: (completion) => {
        // Program is disposed on completion; initial rendering still belongs to Session.
        void this.finishStarting(this.getSignal()).catch((error) => {
          if (!this.isDisposed) capture(error, 'Failed to render completed Lesson')
        })
        this.emit('completed', completion)
      },
      onFailed: (error) => this.fail(error)
    })
    this.addDisposable(this.program)
  }

  async start() {
    if (this.isDisposed || this.program.isDisposed) return
    if (this.started) throw new Error('Playground Lesson session has already started')
    this.started = true
    this.options.startReporter.startAutoReport(3000, { signal: this.getSignal() })
    try {
      await this.startCopilotSession()
    } catch (error) {
      if (this.isDisposed) return
      this.fail(new ActionException(error, { en: 'Failed to start Copilot session', zh: '无法开始 Copilot 会话' }))
      return
    }
    if (this.isDisposed) return
    await this.program.start()
  }

  private async finishStarting(signal: AbortSignal) {
    await this.options.readiness.untilReady(signal)
    this.options.startReporter.report(1)
    if (!this.startingRef.value) return
    const editing = this.context.editing
    // Edits the lesson program makes during startup are not learner progress.
    editing.resetDirty()
    this.startingRef.value = false
    this.addDisposer(
      watch(
        () => editing.dirty,
        (dirty) => {
          if (dirty) this.emit('progressed')
        }
      )
    )
  }

  private fail(error: Exception) {
    this.options.startReporter.report(1)
    this.errorRef.value = error
    this.emit('failed', error)
  }

  private async startCopilotSession() {
    const topic = getPlaygroundCopilotTopic({
      title: this.project.metadata.displayName ?? '',
      copilotContext: this.project.config.copilotContext
    })
    const starting = this.copilot.startSession(topic)
    this.copilotSession = this.copilot.currentSession
    await starting
  }
}
