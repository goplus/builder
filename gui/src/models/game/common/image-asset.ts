import type { Size } from '../../common'
import { getImageSize, type File } from '../../common/file'

/** A costume or backdrop stores the original pixel size, before bitmap scaling. */
export abstract class ImageAsset {
  img: File
  setImg(file: File) {
    this.img = file
    this.setRawSize(file.meta.imgSize ?? null)
  }

  /** Original pixel dimensions recorded in the project, if known. */
  rawSize: Size | null
  setRawSize(size: Size | null) {
    this.rawSize = size
  }

  bitmapResolution: number
  setBitmapResolution(bitmapResolution: number) {
    this.bitmapResolution = bitmapResolution
  }

  /** Measure the logical size on demand without changing the project. */
  async getSize(): Promise<Size> {
    const rawSize = await getImageSize(this.img)
    return {
      width: rawSize.width / this.bitmapResolution,
      height: rawSize.height / this.bitmapResolution
    }
  }

  constructor(file: File, bitmapResolution = 1) {
    this.img = file
    this.rawSize = file.meta.imgSize ?? null
    this.bitmapResolution = bitmapResolution
  }
}
