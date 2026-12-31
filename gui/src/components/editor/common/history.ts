import { shallowReactive } from 'vue'
import Emitter from '@/utils/emitter'
import type { LocaleMessage } from '@/utils/i18n'
import Mutex from '@/utils/mutex'
import type { IProject, ProjectSerialized } from '@/models/project'

export type Action = {
  /** Name of the action, will be displayed to the user */
  name: LocaleMessage
  /**
   * If the action is mergeable.
   * Adjacent **same** (reference-equal) mergeable actions will be merged into one history item.
   */
  mergeable?: boolean
}

type State = {
  snapshot: ProjectSerialized
  /** The action which results in the state */
  action: Action | null
}

/**
 * Groups explicit actions into undo steps for one root project. Each snapshot also includes
 * automatic metadata changes, which do not create steps of their own. The session observes
 * restored snapshots independently, so undo and redo need no storage or autosave hooks here.
 */
export class History extends Emitter<{
  /** Fired under the mutex after each action, undo or redo, even if it fails after validation. */
  action: void
}> {
  constructor(
    private readonly project: IProject,
    /** Share the editing session's mutex. Standalone widgets can use their own. */
    private readonly mutex = new Mutex(),
    /**
     * Max history item num.
     * When exceeded, the old history(s) will be discarded.
     */
    private maxLength = 100
  ) {
    super()
    return shallowReactive(this) as this
  }

  /** The states array records state for all the history items */
  private states: State[] = shallowReactive([])
  /**
   * Index of current state (in states array).
   * If current state not saved to states yet, `index` indicates the next index to save.
   */
  private index = 0
  /** The action which results in current state */
  private action: Action | null = null

  private saveCurrentState() {
    this.states[this.index] = {
      snapshot: this.project.export(),
      action: this.action
    }
  }

  private async goto(index: number) {
    if (index < 0 || index >= this.states.length) throw new Error(`invalid index ${index}`)
    this.saveCurrentState()
    const { action, snapshot } = this.states[index]
    this.index = index
    this.action = action
    try {
      await this.project.load(snapshot)
    } finally {
      this.emit('action')
    }
  }

  getRedoAction() {
    return this.states[this.index + 1]?.action ?? null
  }

  redo() {
    return this.mutex.runExclusive(() => this.goto(this.index + 1))
  }

  getUndoAction() {
    if (this.index === 0) return null
    return this.action
  }

  undo() {
    return this.mutex.runExclusive(() => this.goto(this.index - 1))
  }

  /**
   * Run one user operation under the non-reentrant mutex. Mutate the models directly inside fn.
   * A failed operation can leave changes, which must remain undoable. There is no automatic rollback.
   */
  doAction<T>(
    action: Action,
    fn: () => T | Promise<T>,
    /** Checks preconditions under the session lock, before recording history. */
    validate?: () => void
  ): Promise<T> {
    return this.mutex.runExclusive(async () => {
      validate?.()
      // history after current state (for redo) will be discarded on any action
      this.states.splice(this.index)

      if (this.action !== action || !action.mergeable) {
        this.saveCurrentState()
        this.action = action
        // update & check index with max length
        this.index++
        if (this.index > this.maxLength) {
          this.states.splice(0, this.index - this.maxLength)
          this.index = this.maxLength
        }
      }

      try {
        return await fn()
      } finally {
        // An action can leave changes even if it throws.
        this.emit('action')
      }
    })
  }
}
