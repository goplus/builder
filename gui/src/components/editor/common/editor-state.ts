import type { CloudRecord } from '@/models/common/cloud/storage'
import type { IProject, ProjectSerialized } from '@/models/project'
import { Disposable } from '@/utils/disposable'
import type { IEditing } from './editing'
import type { History } from './history'

/** Coordinates work for this editor’s project. Several editors can share one editing session. */
export interface IEditorState {
  /** The project being edited here, which may be embedded in another project. */
  readonly project: IProject
  /** Only this project's cloud record. Embedded projects never inherit the parent's identity. */
  readonly cloudRecord: CloudRecord | null
  /** Owns transactions, history and persistence for the root project. */
  readonly editing: IEditing
  /** Shortcut for the session’s shared editing.history. */
  readonly history: History
  /** Cancels work for this editor even if its shared session stays open. */
  getSignal(): AbortSignal
  /** Finish session edits and export only this editor's project, without saving. */
  exportProject(): Promise<ProjectSerialized>
}

/** Each editor selects its own project within the shared session. */
export abstract class EditorState<P extends IProject, E extends IEditing = IEditing>
  extends Disposable
  implements IEditorState
{
  abstract readonly cloudRecord: CloudRecord | null

  constructor(
    readonly project: P,
    readonly editing: E
  ) {
    super()
  }

  async exportProject() {
    await this.editing.flushEdits()
    return this.editing.mutex.runExclusive(() => {
      this.getSignal().throwIfAborted()
      return this.project.export()
    })
  }

  get history() {
    return this.editing.history
  }
}
