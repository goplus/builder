import { watch } from 'vue'
import { debounce } from 'lodash'
import { Disposable } from '@/utils/disposable'
import { Cancelled, capture } from '@/utils/exception'
import { isProjectUsingAIInteraction, type GameProject } from '@/models/game/project'
import { ensureAIDescription } from '@/components/project/game/ai-description'
import { CloudEditing, EditingMode, type Editing } from '../common/editing'

/** Only standalone autosaved games generate in the background. Export and publication can also request it. */
export class AIDescriptionUpdater extends Disposable {
  private pending: Promise<string | null> | null = null
  private schedule = debounce(() => {
    void this.flush().catch((error) => capture(error, 'Failed to prepare AI description'))
  }, 1500)

  constructor(
    private project: GameProject,
    private editing: Editing
  ) {
    super()
    this.disposeOnSignal(editing.getSignal())
    this.addDisposer(() => this.schedule.cancel())
    if (editing.project !== project) return
    this.addDisposer(
      watch(
        () =>
          editing.mode === EditingMode.AutoSave &&
          (!(editing instanceof CloudEditing) || editing.online) &&
          project.aiDescription == null &&
          isProjectUsingAIInteraction(project)
            ? project.export()
            : null,
        (input) => {
          if (input) this.schedule()
          else this.schedule.cancel()
        },
        { immediate: true }
      )
    )
  }

  async flush(refresh = false) {
    this.schedule.cancel()
    while (this.pending) {
      try {
        await this.pending
        if (!refresh) return
      } catch (error) {
        // A newer edit may have superseded the request while this one was waiting.
        if (!(error instanceof Cancelled) || this.isDisposed) throw error
      }
    }
    const task = ensureAIDescription(this.project, refresh, this.getSignal(), this.editing.mutex)
    this.pending = task
    try {
      await task
    } finally {
      if (this.pending === task) this.pending = null
    }
  }
}
