import { nanoid } from 'nanoid'
import { computed, reactive, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'

import { readVideoDimensions } from '@/utils/video'
import { extname, join, resolve } from '@/utils/path'
import { fromConfig, listDirs, toConfig, type File, type Files } from '@/models/common/file'

import { validateVideoName } from './asset-name'
import type { PlaygroundCourseProject } from './project'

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

  /** Owning course, or null while the resource is detached. */
  _project: PlaygroundCourseProject | null = null
  setProject(project: PlaygroundCourseProject | null) {
    this._project = project
  }

  /** Unique name for this video within the course’s video collection. */
  name: string
  setName(name: string) {
    const error = validateVideoName(name, this._project)
    if (error != null) throw new Error(`invalid video name ${name}: ${error.en}`)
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

  /** Reads missing dimensions from the current video file when available. */
  async ensureDimensions(signal?: AbortSignal) {
    if (this.width != null && this.height != null) return
    const file = this.file
    try {
      const dimensions = await readVideoDimensions(file, signal)
      if (this.file === file && !signal?.aborted) {
        this.setDimensions(dimensions.width, dimensions.height)
      }
    } catch {
      // Dimensions are optional; failed extraction must not prevent editing or saving.
    }
  }

  /** The source file for this video. */
  file!: File
  setFile(file: File) {
    this.file = file
    const size = file.meta.videoSize
    this.setDimensions(size?.width ?? null, size?.height ?? null)
  }

  private loadedPath: string | null = null

  private files: ComputedRef<Files>

  constructor(name: string, file: File, inits?: VideoInits) {
    this.id = inits?.id ?? nanoid()
    this.name = name
    this.setFile(file)
    const video = reactive(this) as this
    this.files = computed(() => video.exportFilesWithoutMemo())
    return video
  }

  static async load(name: string, files: Files, signal?: AbortSignal) {
    const pathPrefix = getVideoAssetPath(name)
    const configFile = files[join(pathPrefix, videoConfigFileName)]
    if (configFile == null) return null
    const { builder_id: id, path, width, height } = rawVideoConfigSchema.parse(await toConfig(configFile, signal))
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for video ${name} not found`)
    if (file.meta.videoSize == null && isValidVideoDimensions(width, height)) {
      file.meta.videoSize = { width: width!, height: height! }
    }
    return new Video(name, file, { id })
  }

  static async loadAll(files: Files, signal?: AbortSignal) {
    const names = listDirs(files, videoAssetPath)
    const videos = (await Promise.all(names.map((name) => Video.load(name, files, signal)))).filter(
      (video) => video != null
    )
    return videos as Video[]
  }

  export(): Files {
    return toValue(this.files)
  }

  private exportFilesWithoutMemo(): Files {
    const assetPath = getVideoAssetPath(this.name)
    const path = `video${extname(this.file.name)}`
    const config: RawVideoConfig = { path, builder_id: this.id }
    if (this.width != null && this.height != null) {
      config.width = this.width
      config.height = this.height
    }
    return {
      [join(assetPath, videoConfigFileName)]: fromConfig(videoConfigFileName, config),
      [join(assetPath, path)]: this.file
    }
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
