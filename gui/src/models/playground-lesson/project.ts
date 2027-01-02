import { reactive } from 'vue'
import { z } from 'zod'
import { ProjectType } from '@/apis/project'
import { FS, FSScope, type IFS, fixedFile } from '../common/fs'
import { fromText, toText, unprefixFiles, type Files } from '../common/file'
import { ConfigFile, readConfig, writeConfig, TextSource } from '../common/source'
import { fromPortableLayout } from '../common/portable-layout'
import { Project } from '../project'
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
    root: z
      .string()
      .refine((path) => path.split('/').every((part) => part && part !== '.' && part !== '..' && !part.includes('\\')))
  }),
  /** The route initially displayed in the editor. */
  inEditorPath: z.string(),
  /** Copilot instructions supplied by the lesson author. */
  copilotContext: z.string()
})
export type PlaygroundLessonProjectConfig = z.infer<typeof playgroundLessonProjectConfigSchema>

/** A lesson that runs an author-written tutorial program alongside the learner’s embedded game. */
export class PlaygroundLessonProject extends Project {
  readonly type = ProjectType.PlaygroundLesson
  /** XGo source for the author-written program that drives the lesson. */
  lessonCode = ''
  setLessonCode(code: string) {
    this.lessonCode = code
  }

  /** The embedded SPX game that the learner edits and runs. */
  readonly project = new GameProject(this.scope.cd('project'), this.key == null ? null : `${this.key}/game`)

  /** Lesson settings, including the learner’s starting view and Copilot context. */
  config: PlaygroundLessonProjectConfig = {
    project: { type: 'spx', root: 'project' },
    inEditorPath: '',
    copilotContext: ''
  }
  setConfig(config: Partial<PlaygroundLessonProjectConfig>) {
    if (config.project && config.project.root !== this.config.project.root) {
      playgroundLessonProjectConfigSchema.parse({ ...this.config, ...config })
      const destination = this.scope.cd(config.project.root)
      FS.moveRoot(this.project.scope, destination)
    }
    this.config = { ...this.config, ...config }
  }

  /** Lesson-local videos the tutorial program can play by name. */
  readonly videos: Video[] = []
  /** Attaches the video to this lesson, choosing an available video name if needed. */
  addVideo(video: Video) {
    const name = ensureValidVideoName(video.name, this.videos)
    video.setName(name)
    video.mount(this.scope)
    video.setProject(this)
    this.videos.push(video)
  }

  removeVideo(id: string) {
    const index = this.videos.findIndex((video) => video.id === id)
    if (index < 0) throw new Error(`video ${id} not found`)
    const [video] = this.videos.splice(index, 1)
    video.scope.dispose()
    video.setProject(null)
  }

  /** Lesson-local images packaged with the lesson, separate from the game’s assets. */
  readonly images: Image[] = []
  /** Attaches the image to this lesson, choosing an available image name if needed. */
  addImage(image: Image) {
    const name = ensureValidImageName(image.name, this.images)
    image.setName(name)
    image.mount(this.scope)
    image.setProject(this)
    this.images.push(image)
  }

  removeImage(id: string) {
    const index = this.images.findIndex((image) => image.id === id)
    if (index < 0) throw new Error(`image ${id} not found`)
    const [image] = this.images.splice(index, 1)
    image.scope.dispose()
    image.setProject(null)
  }

  private clearMedia() {
    this.videos.splice(0).forEach((video) => video.setProject(null))
    this.images.splice(0).forEach((image) => image.setProject(null))
  }

  constructor(fs: IFS, key: string | null = null) {
    super(fs, key)
    const lesson = reactive(this) as this
    this.bindFiles(false)
    this.addDisposer(() => {
      lesson.project.dispose()
      lesson.clearMedia()
    })
    return lesson
  }

  private source: ConfigFile<PlaygroundLessonProjectConfig> | null = null
  private script: TextSource | null = null
  private bindFiles(loading: boolean) {
    const lesson = reactive(this) as this
    fixedFile(this.scope, configFilePath, () => writeConfig(configFilePath, lesson.config, lesson.source), loading)
    fixedFile(
      this.scope,
      mainLessonFilePath,
      () =>
        lesson.script?.export(mainLessonFilePath, lesson.lessonCode) ?? fromText(mainLessonFilePath, lesson.lessonCode),
      loading
    )
  }

  protected async loadFiles(files: Files, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const index = files[configFilePath]
    if (index == null) throw new Error(`file ${configFilePath} not found`)
    const lessonFile = files[mainLessonFilePath]
    if (lessonFile == null) throw new Error(`file ${mainLessonFilePath} not found`)
    const [source, lessonCode] = await Promise.all([
      readConfig<PlaygroundLessonProjectConfig>(index, signal),
      toText(lessonFile, signal)
    ])
    const config = playgroundLessonProjectConfigSchema.parse(source.config)
    const gameFiles = unprefixFiles(files, config.project.root)
    const game = await fromPortableLayout(gameFiles, ProjectType.Game)
    const parsed = new FSScope(FS.fromFiles(files))
    const [loadedVideos, loadedImages] = await Promise.all([
      Video.loadAll(files, signal, parsed),
      Image.loadAll(files, signal, parsed)
    ])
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
    signal?.throwIfAborted()
    this.resetFiles(parsed)
    this.bindFiles(true)
    this.project.scope.moveTo(this.scope.cd(config.project.root))
    await this.project.load(game, signal)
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
  }
}
