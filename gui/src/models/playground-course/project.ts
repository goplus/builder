import { computed, reactive, toRaw, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'
import { Disposable } from '@/utils/disposable'
import Mutex from '@/utils/mutex'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, prefixFiles, toConfig, toText, unprefixFiles, type Files } from '../common/file'
import type { IProject, PartialMetadata, ProjectSerialized } from '../project'
import { GameProject } from '../game/project'
import { ensureValidImageName, ensureValidVideoName } from './asset-name'
import { Image } from './image'
import { Video } from './video'

export const configFilePath = 'index.json'
export const mainCourseFilePath = 'main_course.gox'

const playgroundCourseProjectConfigSchema = z.object({
  /** The embedded learner project. */
  project: z.object({
    /** Selects the editor the learner gets; `spx` is the only one so far. */
    type: z.literal('spx'),
    /** Directory holding the embedded project's files, without trailing slash. */
    root: z.string()
  }),
  /** The route initially displayed in the editor. */
  inEditorPath: z.string(),
  /** Copilot instructions supplied by the course author. */
  copilotContext: z.string()
})
export type PlaygroundCourseProjectConfig = z.infer<typeof playgroundCourseProjectConfigSchema>

/** A course that runs an author-written tutorial program alongside the learner’s embedded game. */
export class PlaygroundCourseProject extends Disposable implements IProject {
  readonly type = ProjectType.PlaygroundCourse
  readonly mutex = new Mutex()

  readonly metadata: PartialMetadata = {}
  get owner() {
    return this.metadata.owner
  }

  get name() {
    return this.metadata.name
  }

  get revision() {
    return this.metadata.revision
  }

  private checkType(type: PartialMetadata['type']) {
    if (type != null && type !== this.type) throw new Error(`Expected ${this.type} project, received ${type}`)
  }

  setMetadata(metadata: PartialMetadata) {
    this.checkType(metadata.type)
    Object.assign(this.metadata, metadata)
    const { id } = this.metadata
    // The project ID and the legacy course ID belong to different namespaces.
    this.project.setKey(id ? `playground-course:${id}` : null)
  }

  /** XGo source for the author-written program that drives the lesson. */
  courseCode = ''
  setCourseCode(code: string) {
    this.courseCode = code
  }

  /** The embedded SPX game that the learner edits and runs. */
  project = new GameProject(undefined, undefined, this.mutex)

  /** Course settings, including the learner’s starting view and Copilot context. */
  config: PlaygroundCourseProjectConfig = {
    project: { type: 'spx', root: 'project' },
    inEditorPath: '',
    copilotContext: ''
  }
  setConfig(config: Partial<PlaygroundCourseProjectConfig>) {
    this.config = { ...this.config, ...config }
  }

  /** Course-local videos the tutorial program can play by name. */
  readonly videos: Video[] = []
  /** Attaches the video to this course, choosing an available video name if needed. */
  addVideo(video: Video) {
    const name = ensureValidVideoName(video.name, this.videos)
    video.setName(name)
    video.setProject(this)
    this.videos.push(video)
  }

  removeVideo(id: string) {
    const index = this.videos.findIndex((video) => video.id === id)
    if (index < 0) throw new Error(`video ${id} not found`)
    const [video] = this.videos.splice(index, 1)
    video.setProject(null)
  }

  /** Course-local images packaged with the lesson, separate from the game’s assets. */
  readonly images: Image[] = []
  /** Attaches the image to this course, choosing an available image name if needed. */
  addImage(image: Image) {
    const name = ensureValidImageName(image.name, this.images)
    image.setName(name)
    image.setProject(this)
    this.images.push(image)
  }

  removeImage(id: string) {
    const index = this.images.findIndex((image) => image.id === id)
    if (index < 0) throw new Error(`image ${id} not found`)
    const [image] = this.images.splice(index, 1)
    image.setProject(null)
  }

  private clearMedia() {
    this.videos.splice(0).forEach((video) => video.setProject(null))
    this.images.splice(0).forEach((image) => image.setProject(null))
  }

  private files: ComputedRef<Files>

  constructor() {
    super()
    const course = reactive(this) as this
    this.files = computed(() => course.exportFilesWithoutMemo())
    this.addDisposer(() => {
      course.project.dispose()
      course.clearMedia()
    })
    return course
  }

  async load({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
    this.checkType(metadata.type)
    await this.loadFiles(files, signal)
    this.setMetadata(metadata)
  }

  async loadFiles(files: Files, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const index = files[configFilePath]
    if (index == null) throw new Error(`file ${configFilePath} not found`)
    const courseFile = files[mainCourseFilePath]
    if (courseFile == null) throw new Error(`file ${mainCourseFilePath} not found`)
    const [rawConfig, courseCode, loadedVideos, loadedImages] = await Promise.all([
      toConfig(index, signal),
      toText(courseFile, signal),
      Video.loadAll(files, signal),
      Image.loadAll(files, signal)
    ])
    const config = playgroundCourseProjectConfigSchema.parse(rawConfig)
    const videos: Video[] = []
    for (const video of loadedVideos) {
      video.setName(ensureValidVideoName(video.name, videos))
      videos.push(video)
    }
    const images: Image[] = []
    for (const image of loadedImages) {
      image.setName(ensureValidImageName(image.name, images))
      images.push(image)
    }

    // Keep the practice project instance so restoring a snapshot during undo or redo
    // does not recreate its editor state.
    // TODO: Make the in-place reload atomic. A failed or cancelled reload can leave the
    // practice project out of sync with the rest of the course.
    await this.project.loadFiles(unprefixFiles(files, config.project.root))
    signal?.throwIfAborted()
    this.getSignal().throwIfAborted()
    this.config = config
    this.setCourseCode(courseCode)
    this.clearMedia()
    for (const video of videos) {
      video.setProject(this)
      this.videos.push(video)
    }
    for (const image of images) {
      image.setProject(this)
      this.images.push(image)
    }
  }

  private exportFilesWithoutMemo(): Files {
    const files: Files = {
      [configFilePath]: fromConfig(configFilePath, this.config),
      [mainCourseFilePath]: fromText(mainCourseFilePath, this.courseCode),
      ...prefixFiles(this.project.exportFiles(), this.config.project.root)
    }
    for (const video of this.videos) Object.assign(files, video.export())
    for (const image of this.images) Object.assign(files, image.export())
    return files
  }

  exportFiles(): Files {
    return toValue(this.files)
  }

  export(signal?: AbortSignal): Promise<ProjectSerialized> {
    return this.mutex.runExclusive(async () => {
      await Promise.all(this.videos.map((video) => video.ensureDimensions(signal)))
      signal?.throwIfAborted()
      return { metadata: { ...toRaw(this.metadata), type: this.type }, files: this.exportFiles() }
    })
  }
}
