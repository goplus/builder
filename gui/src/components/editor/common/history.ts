import { shallowReactive } from 'vue'
import type { LocaleMessage } from '@/utils/i18n'
import Mutex from '@/utils/mutex'
import { restoreSnapshot, type IProject, type ProjectSerialized } from '@/models/project'

export type Action = {
  /** Name of the action, will be displayed to the user */
  name: LocaleMessage
  /**
   * If the action is mergeable.
   * Adjacent **same** (reference-equal) mergeable actions will be merged into one history item.
   */
  mergeable?: boolean
}

export type State = {
  snapshot: ProjectSerialized
  /** The action which results in the state */
  action: Action | null
}

export class History {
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

  private async goto(index: number) {
    if (index < 0 || index >= this.states.length) throw new Error(`invalid index ${index}`)
    this.states[this.index] = { snapshot: this.project.snapshot(), action: this.action }
    const { action, snapshot } = this.states[index]
    await restoreSnapshot(this.project, snapshot)
    this.index = index
    this.action = action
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

  doAction<T>(
    action: Action,
    fn: () => T | Promise<T>,
    /** Checks preconditions under the session lock, before recording history. */
    validate?: () => void
  ): Promise<T> {
    return this.mutex.runExclusive(async () => {
      validate?.()
      const before = this.project.snapshot()
      try {
        return await fn()
      } finally {
        // A rejected import may have changed nothing. Preserve redo unless there is an edit to undo.
        if (before !== this.project.snapshot()) this.record(action, before)
      }
    })
  }

  private record(action: Action, before: ProjectSerialized) {
    this.states.splice(this.index)
    if (this.action === action && action.mergeable) return

    this.states.push({ snapshot: before, action: this.action })
    this.action = action
    if (this.index === this.maxLength) this.states.shift()
    else this.index++
  }
}
