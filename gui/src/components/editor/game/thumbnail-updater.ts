import { debounce } from 'lodash'
import { watch } from 'vue'
import { Disposable, withTimeout } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import type { File } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'

type ScreenshotTaker = (name: string, signal: AbortSignal) => Promise<File>

/** Update the automatic cover only while a stage viewer is available. */
export class ThumbnailUpdater extends Disposable {
  private viewer: Disposable | null = null
  private flushViewer?: () => Promise<void>

  constructor(private project: GameProject) {
    super()
    this.addDisposer(() => this.viewer?.dispose())
  }

  bindScreenshotTaker(take: ScreenshotTaker) {
    this.getSignal().throwIfAborted()
    if (this.viewer) throw new Error('screenshotTaker already bound')
    const viewer = (this.viewer = new Disposable())
    const project = this.project
    let pending: Disposable | null = null
    const update = debounce(async (request: Disposable) => {
      const files = project.exportGameFiles()
      const previous = project.thumbnail
      try {
        const thumbnail = await withTimeout(3000, (signal) => take('thumbnail', signal), request.getSignal())
        if (!request.isDisposed && project.thumbnail === previous && project.exportGameFiles() === files) {
          project.setThumbnail(thumbnail)
        }
      } catch (error) {
        capture(error, 'failed to update thumbnail')
      } finally {
        if (pending === request) pending = null
      }
    }, 300)

    function cancel() {
      update.cancel()
      pending?.dispose()
      pending = null
    }
    function schedule() {
      cancel()
      pending = new Disposable()
      void update(pending)
    }

    viewer.addDisposer(
      watch([() => project.exportGameFiles(), () => project.thumbnail], ([files, cover], [oldFiles, oldCover]) => {
        // Explicit and restored covers take precedence over queued captures.
        if (cover !== oldCover) cancel()
        else if (files !== oldFiles) schedule()
      })
    )
    this.flushViewer = async () => {
      if (project.thumbnail == null && !pending) schedule()
      // A newer edit can supersede the capture while an explicit export is waiting.
      while (pending) await update.flush()
    }
    viewer.addDisposer(() => {
      cancel()
      this.viewer = null
      this.flushViewer = undefined
    })
    return () => viewer.dispose()
  }

  async flush() {
    await this.flushViewer?.()
  }
}
