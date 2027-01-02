import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import { z } from 'zod'

import { extname, join, resolve } from '@/utils/path'
import { listDirs, type File, type Files } from '@/models/common/file'
import { FS, type IFS, FSScope, type FileEntry, mediaFile, fixedFile, replaceMedia } from '../common/fs'
import { ConfigFile, readConfig, writeConfig, editorId, rememberId } from '@/models/common/source'

import { validateVideoName } from './asset-name'
import type { PlaygroundLessonProject } from './project'

export type VideoInits = {
  id?: string
}

const rawVideoConfigSchema = z.object({
  /** Stable editor ID for this video. The editor assigns one when omitted. */
  builder_id: z.string().optional(),
  /** Path to the video file, resolved from this resource's directory. */
  path: z.string(),
  /** Video frame width in pixels, when known. */
  width: z.number().optional().catch(undefined),
  /** Video frame height in pixels, when known. */
  height: z.number().optional().catch(undefined)
})
export type RawVideoConfig = z.infer<typeof rawVideoConfigSchema>

export const videoAssetPath = 'assets/videos'
const videoConfigFileName = 'index.json'

export function getVideoAssetPath(name: string) {
  return join(videoAssetPath, name)
}

export class Video {
  /** Editor identity preserved when the resource is renamed. */
  id: string

  /** Owning lesson, or null while the resource is detached. */
  _project: PlaygroundLessonProject | null = null
  setProject(project: PlaygroundLessonProject | null) {
    this._project = project
  }

  /** Unique name for this video within the lesson’s video collection. */
  name: string
  setName(name: string) {
    const error = validateVideoName(name, this._project)
    if (error != null) throw new Error(`invalid video name ${name}: ${error.en}`)
    this.scope.rename(name)
    this.name = name
  }

  /** Video width in pixels, or null when unknown. */
  width: number | null = null
  /** Video height in pixels, or null when unknown. */
  height: number | null = null

  get aspectRatio() {
    return this.width != null && this.height != null ? this.width / this.height : null
  }

  setDimensions(width: number | null, height: number | null) {
    const valid = isValidVideoDimensions(width, height)
    this.width = valid ? width : null
    this.height = valid ? height : null
    if (valid) this.file.meta.videoSize = { width: width!, height: height! }
  }

  private readonly media: FileEntry
  readonly scope: FSScope

  /** The source file for this video. */
  get file(): File {
    return this.media.file!
  }

  /** Transfer the resource and its configuration to the lesson. */
  mount(fs: IFS) {
    this.scope.moveTo(fs.cd(getVideoAssetPath(this.name)))
  }

  setFile(file: File) {
    replaceMedia(this.media, file)
    const size = file.meta.videoSize
    this.setDimensions(size?.width ?? null, size?.height ?? null)
  }

  constructor(fs: IFS, name: string, file: File, inits?: VideoInits, original?: string) {
    this.id = inits?.id ?? nanoid()
    this.name = name
    this.scope = new FSScope(fs.cd(getVideoAssetPath(name)))
    const model = reactive(this) as this
    fixedFile(this.scope, videoConfigFileName, () => model.configFile, original != null)
    this.media = mediaFile(this.scope, file, 'video' + extname(file.name), original)
    this.setDimensions(file.meta.videoSize?.width ?? null, file.meta.videoSize?.height ?? null)
    return model
  }

  private source: ConfigFile<RawVideoConfig> | null = null

  static async load(name: string, files: Files, signal?: AbortSignal, fs: IFS = FS.fromFiles(files)) {
    const pathPrefix = getVideoAssetPath(name)
    const configFile = files[join(pathPrefix, videoConfigFileName)]
    if (configFile == null) return null
    const source = await readConfig<RawVideoConfig>(configFile, signal)
    const { builder_id: id, path, width, height } = rawVideoConfigSchema.parse(source.config)
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for video ${name} not found`)
    if (file.meta.videoSize == null && isValidVideoDimensions(width, height)) {
      file.meta.videoSize = { width: width!, height: height! }
    }
    const model = new Video(fs, name, file, { id: id ?? editorId(configFile) }, path)
    model.source = source.bind({
      path: model.media.path,
      builder_id: model.id,
      width: model.width ?? undefined,
      height: model.height ?? undefined
    })
    return model
  }

  static async loadAll(files: Files, signal?: AbortSignal, fs: IFS = FS.fromFiles(files)) {
    const names = listDirs(files, videoAssetPath)
    const videos = (await Promise.all(names.map((name) => Video.load(name, files, signal, fs)))).filter(
      (video) => video != null
    )
    return videos as Video[]
  }

  private get configFile() {
    const path = this.media.path
    const config: RawVideoConfig = { path, builder_id: this.id }
    if (this.width != null && this.height != null) {
      config.width = this.width
      config.height = this.height
    }
    const file = writeConfig(videoConfigFileName, config, this.source)
    return rememberId(file, this.id)
  }
}

function isValidVideoDimensions(width: number | null | undefined, height: number | null | undefined) {
  return (
    typeof width === 'number' &&
    Number.isInteger(width) &&
    width > 0 &&
    typeof height === 'number' &&
    Number.isInteger(height) &&
    height > 0
  )
}
