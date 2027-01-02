import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import { z } from 'zod'

import { extname, join, resolve } from '@/utils/path'
import { listDirs, type File, type Files } from '@/models/common/file'
import { FS, type IFS, FSScope, type FileEntry, mediaFile, fixedFile, replaceMedia } from '../common/fs'
import { ConfigFile, readConfig, writeConfig, editorId, rememberId } from '@/models/common/source'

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
    this.scope.rename(name)
    this.name = name
  }

  private readonly media: FileEntry
  readonly scope: FSScope

  /** The source file for this image. */
  get file(): File {
    return this.media.file!
  }

  /** Transfer the resource and its configuration to the lesson. */
  mount(fs: IFS) {
    this.scope.moveTo(fs.cd(getImageAssetPath(this.name)))
  }

  setFile(file: File) {
    replaceMedia(this.media, file)
  }

  constructor(fs: IFS, name: string, file: File, inits?: ImageInits, original?: string) {
    this.id = inits?.id ?? nanoid()
    this.name = name
    this.scope = new FSScope(fs.cd(getImageAssetPath(name)))
    const model = reactive(this) as this
    fixedFile(this.scope, imageConfigFileName, () => model.configFile, original != null)
    this.media = mediaFile(this.scope, file, 'image' + extname(file.name), original)

    return model
  }

  private source: ConfigFile<RawImageConfig> | null = null

  static async load(name: string, files: Files, signal?: AbortSignal, fs: IFS = FS.fromFiles(files)) {
    const pathPrefix = getImageAssetPath(name)
    const configFile = files[join(pathPrefix, imageConfigFileName)]
    if (configFile == null) return null
    const source = await readConfig<RawImageConfig>(configFile, signal)
    const { builder_id: id, path } = rawImageConfigSchema.parse(source.config)
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for image ${name} not found`)
    const model = new Image(fs, name, file, { id: id ?? editorId(configFile) }, path)
    model.source = source.bind({ path: model.media.path, builder_id: model.id })
    return model
  }

  static async loadAll(files: Files, signal?: AbortSignal, fs: IFS = FS.fromFiles(files)) {
    const names = listDirs(files, imageAssetPath)
    const images = (await Promise.all(names.map((name) => Image.load(name, files, signal, fs)))).filter(
      (image) => image != null
    )
    return images as Image[]
  }

  private get configFile() {
    const path = this.media.path
    const config: RawImageConfig = { path, builder_id: this.id }
    const file = writeConfig(imageConfigFileName, config, this.source)
    return rememberId(file, this.id)
  }
}
