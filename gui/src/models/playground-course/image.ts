import { nanoid } from 'nanoid'
import { computed, reactive, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'

import { extname, join, resolve } from '@/utils/path'
import { fromConfig, listDirs, toConfig, type File, type Files } from '@/models/common/file'

import { validateImageName } from './asset-name'
import type { PlaygroundCourseProject } from './project'

export type ImageInits = {
  id?: string
}

const rawImageConfigSchema = z.object({
  /** Stable editor ID for this image. The editor assigns one when omitted. */
  builder_id: z.string().optional(),
  /** Path to the image file, resolved from this resource's directory. */
  path: z.string()
})
export type RawImageConfig = z.infer<typeof rawImageConfigSchema>

export const imageAssetPath = 'assets/images'
const imageConfigFileName = 'index.json'

export function getImageAssetPath(name: string) {
  return join(imageAssetPath, name)
}

export class Image {
  /** Editor identity preserved when the resource is renamed. */
  id: string

  /** Owning course, or null while the resource is detached. */
  _project: PlaygroundCourseProject | null = null
  setProject(project: PlaygroundCourseProject | null) {
    this._project = project
  }

  /** Unique name for this image within the course’s image collection. */
  name: string
  setName(name: string) {
    const error = validateImageName(name, this._project)
    if (error != null) throw new Error(`invalid image name ${name}: ${error.en}`)
    this.name = name
  }

  /** The source file for this image. */
  file: File
  setFile(file: File) {
    this.file = file
  }

  private loadedPath: string | null = null

  private files: ComputedRef<Files>

  constructor(name: string, file: File, inits?: ImageInits) {
    this.id = inits?.id ?? nanoid()
    this.name = name
    this.file = file
    const image = reactive(this) as this
    this.files = computed(() => image.exportFilesWithoutMemo())
    return image
  }

  static async load(name: string, files: Files, signal?: AbortSignal) {
    const pathPrefix = getImageAssetPath(name)
    const configFile = files[join(pathPrefix, imageConfigFileName)]
    if (configFile == null) return null
    const { builder_id: id, path } = rawImageConfigSchema.parse(await toConfig(configFile, signal))
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for image ${name} not found`)
    return new Image(name, file, { id })
  }

  static async loadAll(files: Files, signal?: AbortSignal) {
    const names = listDirs(files, imageAssetPath)
    const images = (await Promise.all(names.map((name) => Image.load(name, files, signal)))).filter(
      (image) => image != null
    )
    return images as Image[]
  }

  export(): Files {
    return toValue(this.files)
  }

  private exportFilesWithoutMemo(): Files {
    const assetPath = getImageAssetPath(this.name)
    const path = `image${extname(this.file.name)}`
    const config: RawImageConfig = { path, builder_id: this.id }
    return {
      [join(assetPath, imageConfigFileName)]: fromConfig(imageConfigFileName, config),
      [join(assetPath, path)]: this.file
    }
  }
}
