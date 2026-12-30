import { capture } from '@/utils/exception'
import type Mutex from '@/utils/mutex'
import { readVideoDimensions } from '@/utils/video'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { IAutoUpdater, AutoUpdateContext } from '../common/editing'
import { KeyedTaskPool } from '../common/editing/auto-updater'

export class VideoDimensionsUpdater implements IAutoUpdater {
  constructor(
    private project: PlaygroundLessonProject,
    private mutex: Mutex
  ) {}

  private readonly measurements = new KeyedTaskPool(readVideoDimensions, 4)

  update({ signal }: AutoUpdateContext) {
    this.project.videos.forEach(async (video) => {
      if (video.aspectRatio != null) return
      try {
        const file = video.file
        const { width, height } = await this.measurements.run(file, signal)
        await this.mutex.runExclusive(() => {
          if (!signal.aborted && video.file === file && video.aspectRatio == null) video.setDimensions(width, height)
        })
      } catch (e) {
        capture(e, 'Failed to update video dimensions')
      }
    })
  }

  async flush() {
    // Keep video measurements in the background for now to preserve existing behavior.
    // TODO: Revisit whether flushEdits() should wait for video dimensions.
  }
}
