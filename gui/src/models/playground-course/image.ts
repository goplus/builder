import { nanoid } from 'nanoid'
import { reactive } from 'vue'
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
    if (name !== this.name) this.loadedPath = null
    this.name = name
  }

  /** The source file for this image. */
  file: File
  setFile(file: File) {
    if (file !== this.file) this.loadedPath = null
    this.file = file
  }

  private loadedPath: string | null = null

  constructor(name: string, file: File, inits?: ImageInits) {
    this.id = inits?.id ?? nanoid()
    this.name = name
    this.file = file
    return reactive(this) as this
  }

  static async load(name: string, files: Files, signal?: AbortSignal) {
    const pathPrefix = getImageAssetPath(name)
    const configFile = files[join(pathPrefix, imageConfigFileName)]
    if (configFile == null) return null
    const { builder_id: id, path } = rawImageConfigSchema.parse(await toConfig(configFile, signal))
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for image ${name} not found`)
    const image = new Image(name, file, { id })
    image.loadedPath = path
    return image
  }

  static async loadAll(files: Files, signal?: AbortSignal) {
    const names = listDirs(files, imageAssetPath)
    const images = (await Promise.all(names.map((name) => Image.load(name, files, signal)))).filter(
      (image) => image != null
    )
    return images as Image[]
  }

  export(): Files {
    const assetPath = getImageAssetPath(this.name)
    const path = this.loadedPath ?? this.name + extname(this.file.name)
    const config: RawImageConfig = { path: path, builder_id: this.id }
    return {
      [join(assetPath, imageConfigFileName)]: fromConfig(imageConfigFileName, config),
      [resolve(assetPath, path)]: this.file
    }
  }
}
