import { computed, reactive, toRaw, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'
import { Disposable } from '@/utils/disposable'
import Mutex from '@/utils/mutex'
import { ProjectType } from '@/apis/project'
import { fromText, prefixFiles, toText, unprefixFiles, type Files } from '../common/file'
import { ConfigFile, readConfig, writeConfig, TextSource, addFiles, supportingFiles } from '../common/source'
import type { IProject, PartialMetadata, ProjectSerialized } from '../project'
import { readProjectFiles, exportProjectFiles, metadataFileName } from '../common/portable'
import { GameProject } from '../game/project'
import { ensureValidImageName, ensureValidVideoName } from './asset-name'
import { Image } from './image'
import { Video } from './video'

export const configFilePath = 'index.json'
export const mainLessonFilePath = 'main_lesson.gox'

const playgroundLessonProjectConfigSchema = z.object({
  /** The embedded learner project. */
  project: z.object({
    /** Selects the editor the learner gets; `spx` is the only one so far. */
    type: z.literal('spx'),
    /** Directory holding the embedded project's files, without trailing slash. */
    root: z.string()
  }),
  /** The route initially displayed in the editor. */
  inEditorPath: z.string(),
  /** Copilot instructions supplied by the lesson author. */
  copilotContext: z.string()
})
export type PlaygroundLessonProjectConfig = z.infer<typeof playgroundLessonProjectConfigSchema>

/** A lesson that runs an author-written tutorial program alongside the learner’s embedded game. */
export class PlaygroundLessonProject extends Disposable implements IProject {
  readonly type = ProjectType.PlaygroundLesson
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
    this.project.setKey(id ? `playground-lesson:${id}` : null)
  }

  /** XGo source for the author-written program that drives the lesson. */
  lessonCode = ''
  setLessonCode(code: string) {
    this.lessonCode = code
  }

  /** The embedded SPX game that the learner edits and runs. */
  project = new GameProject(undefined, undefined, this.mutex)

  /** Lesson settings, including the learner’s starting view and Copilot context. */
  config: PlaygroundLessonProjectConfig = {
    project: { type: 'spx', root: 'project' },
    inEditorPath: '',
    copilotContext: ''
  }
  setConfig(config: Partial<PlaygroundLessonProjectConfig>) {
    this.config = { ...this.config, ...config }
  }

  /** Lesson-local videos the tutorial program can play by name. */
  readonly videos: Video[] = []
  /** Attaches the video to this lesson, choosing an available video name if needed. */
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

  /** Lesson-local images packaged with the lesson, separate from the game’s assets. */
  readonly images: Image[] = []
  /** Attaches the image to this lesson, choosing an available image name if needed. */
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
  private hasEmbeddedMetadata = false

  constructor() {
    super()
    const lesson = reactive(this) as this
    this.files = computed(() => lesson.exportFilesWithoutMemo())
    this.addDisposer(() => {
      lesson.project.dispose()
      lesson.clearMedia()
    })
    return lesson
  }

  async load({ metadata, files, metadataSource }: ProjectSerialized, signal?: AbortSignal) {
    this.checkType(metadata.type)
    await this.loadFiles(files, signal)
    this.setMetadata(metadata)
    this.metadataSource = metadataSource
  }

  private metadataSource: ProjectSerialized['metadataSource']
  private source: ConfigFile<PlaygroundLessonProjectConfig> | null = null
  private script: TextSource | null = null
  private supporting: Files = {}

  async loadFiles(files: Files, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const index = files[configFilePath]
    if (index == null) throw new Error(`file ${configFilePath} not found`)
    const lessonFile = files[mainLessonFilePath]
    if (lessonFile == null) throw new Error(`file ${mainLessonFilePath} not found`)
    const [source, lessonCode, loadedVideos, loadedImages] = await Promise.all([
      readConfig<PlaygroundLessonProjectConfig>(index, signal),
      toText(lessonFile, signal),
      Video.loadAll(files, signal),
      Image.loadAll(files, signal)
    ])
    const config = playgroundLessonProjectConfigSchema.parse(source.config)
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
    // practice project out of sync with the rest of the lesson.
    const embedded = unprefixFiles(files, config.project.root)
    const hasMetadata = embedded[metadataFileName] != null
    if (hasMetadata) await this.project.load(await readProjectFiles(embedded))
    else await this.project.loadFiles(embedded)
    this.hasEmbeddedMetadata = hasMetadata
    signal?.throwIfAborted()
    this.getSignal().throwIfAborted()
    this.config = config
    this.source = source.bind(config)
    this.script = new TextSource(lessonFile, lessonCode)
    this.setLessonCode(lessonCode)
    this.clearMedia()
    for (const video of videos) {
      video.setProject(this)
      this.videos.push(video)
    }
    for (const image of images) {
      image.setProject(this)
      this.images.push(image)
    }
    this.supporting = {}
    this.supporting = supportingFiles(files, this.exportFilesWithoutMemo())
  }

  private exportFilesWithoutMemo(): Files {
    const files: Files = {
      [configFilePath]: writeConfig(configFilePath, this.config, this.source),
      [mainLessonFilePath]:
        this.script?.export(mainLessonFilePath, this.lessonCode) ?? fromText(mainLessonFilePath, this.lessonCode),
      ...prefixFiles(
        this.hasEmbeddedMetadata ? exportProjectFiles(this.project.snapshot()) : this.project.exportFiles(),
        this.config.project.root
      )
    }
    for (const video of this.videos) addFiles(files, video.export({ includeDimensions: this.owner != null }))
    for (const image of this.images) addFiles(files, image.export())
    return addFiles(files, this.supporting)
  }

  exportFiles(): Files {
    return toValue(this.files)
  }

  export(signal?: AbortSignal): Promise<ProjectSerialized> {
    return this.mutex.runExclusive(async () => {
      if (this.owner != null) await Promise.all(this.videos.map((video) => video.ensureDimensions(signal)))
      signal?.throwIfAborted()
      return {
        metadata: { ...toRaw(this.metadata), type: this.type },
        files: this.exportFiles(),
        metadataSource: this.metadataSource
      }
    })
  }
}
