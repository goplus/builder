import { reactive } from 'vue'
import { nanoid } from 'nanoid'

import { isSvgMimeType } from '@/utils/file'
import { encodeFilename, extname, resolve } from '@/utils/path'
import { adaptImg } from '@/utils/spx'
import type { File, Files } from '../common/file'
import { FS, type IFS, type FileEntry } from '../common/fs'
import { ConfigSource } from '../common/source'
import { ImageAsset } from './common/image-asset'
import { getCostumeName, validateCostumeName } from './common/asset-name'
import type { Sprite } from './sprite'
import type { Animation } from './animation'

/** Offset of the costume’s pivot from the top-left corner of the image. */
export type Pivot = {
  /** The x offset. Positive value means right direction, negative means left direction. */
  x: number
  /** The y offset. Positive value means down direction, negative means up direction. */
  y: number
}

export type CostumeInits = {
  id?: string
  /**
   * Offset of the costume’s pivot from the top-left corner of the image.
   * Note: This value is relative to the costume's final size and is already divided by bitmapResolution;
   * for example, if the image is 200x200 and bitmapResolution is 2, then a pivot of (50, 50) represents the image center.
   */
  pivot?: Pivot
  faceRight?: number
  bitmapResolution?: number
}

export type RawCostumeConfig = Omit<CostumeInits, 'id' | 'pivot'> & {
  /**
   * Offset on x-axis of the costume pivot from left-top corner of the image.
   * Positive value means right direction, negative means left direction.
   * Note: This value is relative to the costume's raw size and is not divided by bitmapResolution;
   * for SVG, this image-top-left-based value differs from Scratch's rotationCenterX which is based on viewBox origin.
   */
  x?: number
  /**
   * Offset on y-axis of the costume pivot from left-top corner of the image.
   * Positive value means down direction, negative means up direction.
   * Note: This value is relative to the costume's raw size and is not divided by bitmapResolution;
   * for SVG, this image-top-left-based value differs from Scratch's rotationCenterY which is based on viewBox origin.
   */
  y?: number
  builder_id?: string
  name?: string
  path?: string
  /* Optional image width for engine performance optimization */
  imageWidth?: number
  /* Optional image height for engine performance optimization */
  imageHeight?: number
}

type CostumeLoadOptions = {
  /** Path of directory which contains the sprite's config file */
  basePath: string
  includeId?: boolean
}

export class Costume extends ImageAsset {
  private source: ConfigSource<RawCostumeConfig> | null = null
  id: string

  /** Namespace for frames created in the animation editor. */
  framePrefix = ''

  parent: Sprite | Animation | null = null
  setParent(parent: Sprite | Animation | null) {
    this.parent = parent
  }

  name: string
  setName(
    name: string,
    /** Accept the name without interactive validation; used when loading or cloning existing data. */
    preserve = false
  ) {
    if (!preserve) {
      const err = validateCostumeName(name, this.parent)
      if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    }
    this.name = name
  }

  /**
   * Offset of the costume’s pivot from the top-left corner of the image.
   * Note: This value is relative to the costume's final size and is already divided by bitmapResolution;
   * for example, if the image is 200x200 and bitmapResolution is 2, then a pivot of (50, 50) represents the image center.
   */
  pivot: Pivot
  setPivot(pivot: Pivot) {
    this.pivot = pivot
  }

  faceRight: number
  setFaceRight(faceRight: number) {
    this.faceRight = faceRight
  }

  constructor(fs: IFS, name: string, file: File, inits?: CostumeInits, original?: string | FileEntry) {
    super(fs, file, encodeFilename('costume-' + name + extname(file.name)), inits?.bitmapResolution, original)
    this.name = name
    this.pivot = inits?.pivot ?? { x: 0, y: 0 }
    this.faceRight = inits?.faceRight ?? 0
    this.id = inits?.id ?? nanoid()
    return reactive(this) as this
  }

  clone(preserveId = false, fs: IFS = new FS(), shared?: FileEntry) {
    const copy = new Costume(
      fs,
      this.name,
      this.img,
      {
        id: preserveId ? this.id : undefined,
        pivot: this.pivot,
        faceRight: this.faceRight,
        bitmapResolution: this.bitmapResolution
      },
      shared
    )
    copy.source = this.source
    copy.framePrefix = this.framePrefix
    return copy
  }

  /**
   * Set pivot (x, y) automatically based on the image size.
   * TODO: review the relation between `autoFit` & `Costume.create`
   */
  async autoFit() {
    const size = await this.getSize()
    this.setPivot({
      x: size.width / 2,
      y: size.height / 2
    })
  }

  /**
   * Create instance with default inits
   * NOTE: the "default" means default behavior for builder, not the default behavior of spx
   */
  static async create(nameBase: string, file: File, inits?: CostumeInits) {
    const adaptedFile = await adaptImg(file)
    return new Costume(new FS(), getCostumeName(null, nameBase), adaptedFile, {
      bitmapResolution: isSvgMimeType(file.type) ? 1 : 2,
      ...inits
    })
  }

  static load(
    original: RawCostumeConfig,
    files: Files,
    { basePath, includeId = true }: CostumeLoadOptions,
    runtimeId?: string,
    fs?: IFS
  ) {
    const {
      builder_id: id,
      name,
      path,
      x = 0,
      y = 0,
      bitmapResolution = 1,
      imageWidth,
      imageHeight,
      ...inits
    } = original
    if (name == null) throw new Error(`name expected for costume`)
    if (path == null) throw new Error(`path expected for costume ${name}`)
    const file = files[resolve(basePath, path)]
    if (file == null) throw new Error(`file ${path} for costume ${name} not found`)
    if (imageWidth != null && imageHeight != null && file.meta.imgSize == null) {
      file.meta.imgSize = { width: imageWidth, height: imageHeight }
    }
    const model = new Costume(
      fs?.cd(basePath) ?? FS.fromFiles({ [path]: file }),
      name,
      file,
      {
        ...inits,
        bitmapResolution,
        pivot: {
          x: x / bitmapResolution,
          y: y / bitmapResolution
        },
        id: includeId ? id ?? runtimeId : undefined
      },
      path
    )
    if (includeId) {
      model.source = new ConfigSource(original, model.buildConfig())
    }
    return model
  }

  /** Keep existing SPX frame names when an animation uses unprefixed costumes. */
  exportName(prefix: string) {
    return this.source?.original.name === this.name ? this.name : prefix + this.name
  }

  /** SPX costume fragment for its sprite or generation result. */
  buildConfig({
    includeId = true,
    namePrefix = ''
  }: { includeId?: boolean; namePrefix?: string } = {}): RawCostumeConfig {
    const source = includeId ? this.source : null
    const name = this.exportName(namePrefix)
    const config: RawCostumeConfig = {
      x: this.pivot.x * this.bitmapResolution,
      y: this.pivot.y * this.bitmapResolution,
      faceRight: this.faceRight,
      bitmapResolution: this.bitmapResolution,
      name,
      path: this.image.path
    }
    if (includeId) config.builder_id = this.id
    if (this.rawSize != null) {
      config.imageWidth = this.rawSize.width
      config.imageHeight = this.rawSize.height
    }
    return source?.update(config) ?? config
  }
}
