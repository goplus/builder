import { computed, reactive, toRaw, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'
import { Disposable } from '@/utils/disposable'
import Mutex from '@/utils/mutex'
import { ProjectType } from '@/apis/project'
import { fromText, toText, type Files } from '../common/file'
import { ConfigFile, readConfig, writeConfig, TextSource, addFiles, supportingFiles } from '../common/source'
import type { IProject, PartialMetadata, ProjectSerialized } from '../project'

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
    return project
  }

  async load({ metadata, files, metadataSource }: ProjectSerialized, signal?: AbortSignal) {
    this.checkType(metadata.type)
    await this.loadFiles(files, signal)
    this.metadataSource = metadataSource
    Object.assign(this.metadata, metadata)
  }

  private metadataSource: ProjectSerialized['metadataSource']
  private source: ConfigFile<RawGuidedLessonConfig> | null = null
  private script: TextSource | null = null
  private supporting: Files = {}

  async loadFiles(files: Files, signal?: AbortSignal) {
    const index = files[configFilePath]
    const promptFile = files[promptFilePath]
    if (index == null || promptFile == null)
      throw new Error(`Guided lesson requires ${configFilePath} and ${promptFilePath}`)
    const [source, prompt] = await Promise.all([
      readConfig<RawGuidedLessonConfig>(index, signal),
      toText(promptFile, signal)
    ])
    const { entrypoint } = rawGuidedLessonConfigSchema.parse(source.config)
    signal?.throwIfAborted()
    this.setEntrypoint(entrypoint)
    this.setPrompt(prompt)
    this.script = new TextSource(promptFile, prompt)
    this.source = source.bind({ entrypoint })
    this.supporting = supportingFiles(files, { [configFilePath]: index, [promptFilePath]: promptFile })
  }

  private exportFilesWithoutMemo(): Files {
    const config: RawGuidedLessonConfig = { entrypoint: this.entrypoint }
    return addFiles(
      {
        [configFilePath]: writeConfig(configFilePath, config, this.source),
        [promptFilePath]: this.script?.export(promptFilePath, this.prompt) ?? fromText(promptFilePath, this.prompt)
      },
      this.supporting
    )
  }

  private exportFilesComputed: ComputedRef<Files>
  exportFiles() {
    return toValue(this.exportFilesComputed)
  }

  export(signal?: AbortSignal): Promise<ProjectSerialized> {
    return this.mutex.runExclusive(() => {
      signal?.throwIfAborted()
      return {
        metadata: { ...toRaw(this.metadata), type: this.type },
        files: this.exportFiles(),
        metadataSource: this.metadataSource
      }
    })
  }
}
