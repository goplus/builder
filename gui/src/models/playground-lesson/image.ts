import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import { z } from 'zod'

import { ConfigFile, readConfig, writeConfig, mediaPath, editorId, rememberId, addFiles } from '@/models/common/source'
import { extname, join, resolve } from '@/utils/path'
import { listDirs, type File, type Files } from '@/models/common/file'

import { validateImageName } from './asset-name'
import type { PlaygroundLessonProject } from './project'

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

  /** Owning lesson, or null while the resource is detached. */
  _project: PlaygroundLessonProject | null = null
  setProject(project: PlaygroundLessonProject | null) {
    this._project = project
  }

  /** Unique name for this image within the lesson’s image collection. */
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

  constructor(name: string, file: File, inits?: ImageInits) {
    this.id = inits?.id ?? nanoid()
    this.name = name
    this.file = file
    return reactive(this) as this
  }

  private source: ConfigFile<RawImageConfig> | null = null

  static async load(name: string, files: Files, signal?: AbortSignal) {
    const pathPrefix = getImageAssetPath(name)
    const configFile = files[join(pathPrefix, imageConfigFileName)]
    if (configFile == null) return null
    const source = await readConfig<RawImageConfig>(configFile, signal)
    const { builder_id: id, path } = rawImageConfigSchema.parse(source.config)
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for image ${name} not found`)
    const model = new Image(name, file, { id: id ?? editorId(configFile) })
    model.source = source.bind({ path, builder_id: model.id })
    return model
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
    const path = mediaPath(this.source?.original.path, 'image' + extname(this.file.name))
    const config: RawImageConfig = { path, builder_id: this.id }
    const file = writeConfig(imageConfigFileName, config, this.source)
    return addFiles(
      { [join(assetPath, imageConfigFileName)]: rememberId(file, this.id) },
      { [resolve(assetPath, path)]: this.file }
    )
  }
}
