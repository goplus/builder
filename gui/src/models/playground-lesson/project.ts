import { computed, reactive, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'
import { Disposable } from '@/utils/disposable'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, prefixFiles, toConfig, toText, unprefixFiles, type Files } from '../common/file'
import { readPortableProject, writePortableProject } from '../common/portable-layout'
import {
  projectMetadata,
  serializeProject,
  type IProject,
  type PartialMetadata,
  type ProjectSerialized
} from '../project'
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
  readonly snapshot: () => ProjectSerialized

  readonly metadata = projectMetadata(this.type, {})

  private checkType(type: PartialMetadata['type']) {
    if (type != null && type !== this.type) throw new Error(`Expected ${this.type} project, received ${type}`)
  }

  setMetadata(metadata: PartialMetadata) {
    this.checkType(metadata.type)
    Object.assign(this.metadata, metadata)
  }

  /** XGo source for the author-written program that drives the lesson. */
  lessonCode = ''
  setLessonCode(code: string) {
    this.lessonCode = code
  }

  /** The embedded SPX game that the learner edits and runs. */
  project = new GameProject()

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

  constructor() {
    super()
    const lesson = reactive(this) as this
    const lessonFiles = computed(() => lesson.exportLessonFiles())
    const gameFiles = computed(() => writePortableProject(lesson.project.snapshot()))
    this.files = computed(() => ({
      ...lessonFiles.value,
      ...prefixFiles(gameFiles.value, lesson.config.project.root)
    }))
    const snapshot = computed(() => serializeProject(lesson))
    this.snapshot = () => snapshot.value
    this.addDisposer(() => {
      lesson.project.dispose()
      lesson.clearMedia()
    })
    return lesson
  }

  async load({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
    this.checkType(metadata.type)
    await this.loadFiles(files, signal)
    this.setMetadata(metadata)
  }

  private async loadGame(files: Files, root: string, signal?: AbortSignal) {
    const gameFiles = unprefixFiles(files, root)
    if (sameFiles(gameFiles, unprefixFiles(this.exportFiles(), this.config.project.root))) return
    const embedded = await readPortableProject(gameFiles, ProjectType.Game)
    signal?.throwIfAborted()
    // A metadata-only change should keep the live sprites and stage.
    if (sameFiles(embedded.files, this.project.exportFiles())) this.project.setMetadata(embedded.metadata)
    else await this.project.load(embedded)
  }

  async loadFiles(files: Files, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const index = files[configFilePath]
    if (index == null) throw new Error(`file ${configFilePath} not found`)
    const lessonFile = files[mainLessonFilePath]
    if (lessonFile == null) throw new Error(`file ${mainLessonFilePath} not found`)
    // Reuse live lesson media when undoing an edit confined to the game directory.
    const root = this.config.project.root
    const current = this.exportFiles()
    if (index === current[configFilePath] && sameFiles(files, current, root + '/'))
      return this.loadGame(files, root, signal)
    const [rawConfig, lessonCode, loadedVideos, loadedImages] = await Promise.all([
      toConfig(index, signal),
      toText(lessonFile, signal),
      Video.loadAll(files, signal),
      Image.loadAll(files, signal)
    ])
    const config = playgroundLessonProjectConfigSchema.parse(rawConfig)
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
    await this.loadGame(files, config.project.root, signal)
    signal?.throwIfAborted()
    this.getSignal().throwIfAborted()
    this.config = config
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
  }

  private exportLessonFiles(): Files {
    const files: Files = {
      [configFilePath]: fromConfig(configFilePath, this.config),
      [mainLessonFilePath]: fromText(mainLessonFilePath, this.lessonCode)
    }
    for (const video of this.videos) Object.assign(files, video.export())
    for (const image of this.images) Object.assign(files, image.export())
    return files
  }

  exportFiles(): Files {
    return toValue(this.files)
  }

  async export(signal?: AbortSignal): Promise<ProjectSerialized> {
    await Promise.all(this.videos.map((video) => video.ensureDimensions(signal)))
    signal?.throwIfAborted()
    return serializeProject(this)
  }
}

/** File objects are immutable. Compare references without reading their contents. */
function sameFiles(a: Files, b: Files, excludePrefix?: string) {
  const paths = (files: Files) =>
    Object.keys(files).filter((path) => excludePrefix == null || !path.startsWith(excludePrefix))
  const keys = paths(a)
  return keys.length === paths(b).length && keys.every((path) => a[path] === b[path])
}
