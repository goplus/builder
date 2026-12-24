import { computed, reactive, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'
import { Disposable } from '@/utils/disposable'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, toConfig, toText, type Files } from '../common/file'
import {
  projectMetadata,
  serializeProject,
  type IProject,
  type PartialMetadata,
  type ProjectSerialized
} from '../project'

const configFilePath = 'index.json'
const promptFilePath = 'prompt.md'

const rawGuidedLessonConfigSchema = z.object({
  /** XBuilder route opened when the learner starts the lesson. */
  entrypoint: z.string()
})
type RawGuidedLessonConfig = z.infer<typeof rawGuidedLessonConfigSchema>

/** A lesson in which Copilot guides the learner from an author-selected starting page. */
export class GuidedLessonProject extends Disposable implements IProject {
  readonly type = ProjectType.GuidedLesson
  readonly snapshot: () => ProjectSerialized

  readonly metadata = projectMetadata(this.type, {})

  private checkType(type: PartialMetadata['type']) {
    if (type != null && type !== this.type) throw new Error(`Expected ${this.type} project, received ${type}`)
  }

  setMetadata(metadata: PartialMetadata) {
    this.checkType(metadata.type)
    Object.assign(this.metadata, metadata)
  }

  /** XBuilder route opened when the learner starts the lesson. */
  entrypoint = ''
  setEntrypoint(entrypoint: string) {
    this.entrypoint = entrypoint
  }

  /** Author-written Markdown instructions for the Copilot guiding this lesson. */
  prompt = ''
  setPrompt(prompt: string) {
    this.prompt = prompt
  }

  constructor() {
    super()
    const project = reactive(this) as this
    this.exportFilesComputed = computed(() => project.exportFilesWithoutMemo())
    const snapshot = computed(() => serializeProject(project))
    this.snapshot = () => snapshot.value
    return project
  }

  async load({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
    this.checkType(metadata.type)
    await this.loadFiles(files, signal)
    Object.assign(this.metadata, metadata)
  }

  async loadFiles(files: Files, signal?: AbortSignal) {
    const index = files[configFilePath]
    const promptFile = files[promptFilePath]
    if (index == null || promptFile == null)
      throw new Error(`Guided lesson requires ${configFilePath} and ${promptFilePath}`)
    const [config, prompt] = await Promise.all([toConfig(index, signal), toText(promptFile, signal)])
    const { entrypoint } = rawGuidedLessonConfigSchema.parse(config)
    signal?.throwIfAborted()
    this.setEntrypoint(entrypoint)
    this.setPrompt(prompt)
  }

  private exportFilesWithoutMemo(): Files {
    const config: RawGuidedLessonConfig = { entrypoint: this.entrypoint }
    return {
      [configFilePath]: fromConfig(configFilePath, config),
      [promptFilePath]: fromText(promptFilePath, this.prompt)
    }
  }

  private exportFilesComputed: ComputedRef<Files>
  exportFiles() {
    return toValue(this.exportFilesComputed)
  }

  async export(signal?: AbortSignal): Promise<ProjectSerialized> {
    signal?.throwIfAborted()
    return serializeProject(this)
  }
}
