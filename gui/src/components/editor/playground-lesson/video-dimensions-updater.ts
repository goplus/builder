import type Mutex from '@/utils/mutex'
import { readVideoDimensions } from '@/utils/video'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { IAutoUpdater, AutoUpdateContext } from '../common/editing'

export class VideoDimensionsUpdater implements IAutoUpdater {
  private pending: Promise<unknown> = Promise.resolve()

  constructor(
    private project: PlaygroundLessonProject,
    private mutex: Mutex
  ) {}

  update({ signal }: AutoUpdateContext) {
    this.pending = Promise.allSettled(
      this.project.videos.map(async (video) => {
        if (video.aspectRatio != null) return
        const file = video.file
        const { width, height } = await readVideoDimensions(file, signal)
        await this.mutex.runExclusive(() => {
          if (!signal.aborted && video.file === file && video.aspectRatio == null) video.setDimensions(width, height)
        })
      })
    )
  }

  async flush() {
    await this.pending
  }
}
