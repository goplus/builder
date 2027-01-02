import { type IFS, FSScope, FileEntry, mediaFile, replaceMedia } from '../../common/fs'
import type { Size } from '../../common'
import { getImageSize, type File } from '../../common/file'

/** A costume or backdrop stores the original pixel size, before bitmap scaling. */
export abstract class ImageAsset {
  readonly scope: FSScope
  readonly image: FileEntry
  get img(): File {
    return this.image.file!
  }
  setImg(file: File) {
    replaceMedia(this.image, file)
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

  constructor(fs: IFS, file: File, preferred: string, bitmapResolution = 1, original?: string | FileEntry) {
    this.scope = new FSScope(fs)
    this.image = mediaFile(this.scope, file, preferred, original)
    this.rawSize = file.meta.imgSize ?? null
    this.bitmapResolution = bitmapResolution
  }
}
