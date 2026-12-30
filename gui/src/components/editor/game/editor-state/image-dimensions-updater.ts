import { withTimeout } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import type Mutex from '@/utils/mutex'
import { getImageSize, type File } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'
import type { IAutoUpdater, AutoUpdateContext } from '../../common/editing'
import { KeyedTaskPool } from '../../common/editing/auto-updater'

export class ImageDimensionsUpdater implements IAutoUpdater {
  constructor(
    private project: GameProject,
    private mutex: Mutex
  ) {}

  private readonly measurements = new KeyedTaskPool((file: File) => withTimeout(10000, () => getImageSize(file)), 10)

  update({ signal }: AutoUpdateContext) {
    const { stage, sprites } = this.project
    const images = [...stage.backdrops, ...sprites.flatMap((sprite) => sprite.getAllCostumes())]
    images.forEach(async (image) => {
      if (image.rawSize != null) return
      try {
        const file = image.img
        const size = await this.measurements.run(file, signal)
        await this.mutex.runExclusive(() => {
          if (!signal.aborted && image.img === file && image.rawSize == null) image.setRawSize(size)
        })
      } catch (e) {
        capture(e, 'Failed to update image dimensions')
      }
    })
  }

  async flush() {
    // Keep image measurements in the background for now to preserve existing behavior.
    // TODO: Revisit whether flushEdits() should wait for image dimensions.
  }
}
