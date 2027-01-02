import { debounce } from 'lodash'
import type Mutex from '@/utils/mutex'
import { Disposable, mergeSignals, withTimeout } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import type { File } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'
import type { IAutoUpdater, AutoUpdateContext } from '../../common/editing'

export type ScreenshotTaker = (name: string, signal: AbortSignal) => Promise<File>

/** A capture belongs to both the current edit and the mounted viewer. */
export class ThumbnailUpdater extends Disposable implements IAutoUpdater {
  private viewer?: { take: ScreenshotTaker; controller: AbortController }
  private signal?: AbortSignal
  private cover: File | null = null
  private pending: Promise<void> | null = null
  private scheduled = false
  private schedule = debounce(() => void this.flush(), 300)

  constructor(
    private project: GameProject,
    private mutex: Mutex
  ) {
    super()
    this.addDisposer(() => this.unbind())
  }

  update({ isInit, signal }: AutoUpdateContext) {
    this.signal = signal
    const previous = this.cover
    this.cover = this.project.thumbnail
    signal.addEventListener('abort', () => this.cancel(), { once: true })
    // Preserve covers supplied by a load, import or undo.
    if (this.cover && (isInit || this.cover !== previous)) return
    if (this.viewer) {
      this.scheduled = true
      this.schedule()
    }
  }

  bindScreenshotTaker(take: ScreenshotTaker) {
    this.getSignal().throwIfAborted()
    if (this.viewer) throw new Error('screenshotTaker already bound')
    this.viewer = { take, controller: new AbortController() }
    return () => this.unbind()
  }

  private cancel() {
    this.scheduled = false
    this.schedule.cancel()
    this.pending = null
  }

  private unbind() {
    this.viewer?.controller.abort()
    this.viewer = undefined
    this.cancel()
  }

  async flush() {
    const { viewer, signal } = this
    if (!viewer || !signal || signal.aborted) return
    if (this.pending) return this.pending
    if (this.project.thumbnail && (!this.scheduled || this.project.thumbnail !== this.cover)) return
    this.scheduled = false
    this.schedule.cancel()
    const task = this.capture(viewer.take, mergeSignals(signal, viewer.controller.signal))
    this.pending = task
    try {
      await task
    } finally {
      if (this.pending === task) this.pending = null
    }
  }

  private async capture(take: ScreenshotTaker, signal: AbortSignal) {
    const previous = this.project.thumbnail
    try {
      const thumbnail = await withTimeout(3000, (s) => take('thumbnail', s), signal)
      await this.mutex.runExclusive(() => {
        if (!signal.aborted && this.project.thumbnail === previous) {
          this.project.setThumbnail(thumbnail)
          this.cover = thumbnail
        }
      })
    } catch (error) {
      if (!signal.aborted) capture(error, 'failed to update thumbnail')
    }
  }
}
