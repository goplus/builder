import { withTimeout } from '@/utils/disposable'
import type Mutex from '@/utils/mutex'
import { getImageSize } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'
import type { IAutoUpdater, AutoUpdateContext } from '../../common/editing'

export class ImageDimensionsUpdater implements IAutoUpdater {
  private pending: Promise<unknown> = Promise.resolve()

  constructor(
    private project: GameProject,
    private mutex: Mutex
  ) {}

  update({ signal }: AutoUpdateContext) {
    const { stage, sprites } = this.project
    const images = [...stage.backdrops, ...sprites.flatMap((sprite) => sprite.getAllCostumes())]
    this.pending = Promise.allSettled(
      images.map(async (image) => {
        if (image.rawSize != null) return
        const file = image.img
        const size = await withTimeout(10000, () => getImageSize(file), signal)
        await this.mutex.runExclusive(() => {
          if (!signal.aborted && image.img === file && image.rawSize == null) image.setRawSize(size)
        })
      })
    )
  }

  async flush() {
    await this.pending
  }
}
