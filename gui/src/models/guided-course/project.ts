import { computed, reactive, toValue, type ComputedRef } from 'vue'
import { z } from 'zod'
import { Disposable } from '@/utils/disposable'
import Mutex from '@/utils/mutex'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, toConfig, toText, type Files } from '../common/file'
import type { IProject, PartialMetadata, ProjectSerialized } from '../project'

const configFilePath = 'index.json'
const promptFilePath = 'prompt.md'

const rawGuidedCourseConfigSchema = z
  .object({
    /** XBuilder route opened when the learner starts the course. */
    entrypoint: z.string()
  })
  .passthrough()
type RawGuidedCourseConfig = z.infer<typeof rawGuidedCourseConfigSchema>

export async function readGuidedCourseConfig(files: Files, signal?: AbortSignal) {
  const index = files[configFilePath]
  if (index == null) throw new Error(`Guided course requires ${configFilePath}`)
  return rawGuidedCourseConfigSchema.parse(await toConfig(index, signal))
}

/** A course in which Copilot guides the learner from an author-selected starting page. */
export class GuidedCourseProject extends Disposable implements IProject {
  readonly type = ProjectType.GuidedCourse
  readonly mutex = new Mutex()

  readonly metadata: PartialMetadata = {}
  get owner() {
    return this.metadata.owner
  }

  get name() {
    return this.metadata.name
  }

  private checkType(type: PartialMetadata['type']) {
    if (type != null && type !== this.type) throw new Error(`Expected ${this.type} project, received ${type}`)
  }

  setMetadata(metadata: PartialMetadata) {
    this.checkType(metadata.type)
    Object.assign(this.metadata, metadata)
  }

  /** XBuilder route opened when the learner starts the course. */
  entrypoint = ''
  setEntrypoint(entrypoint: string) {
    this.entrypoint = entrypoint
  }

  /** Author-written Markdown instructions for the Copilot guiding this course. */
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

  async load({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
    this.checkType(metadata.type)
    await this.loadFiles(files, signal)
    Object.assign(this.metadata, metadata)
  }

  /** A replacement may persist the validated contents before making them visible in the editor. */
  async loadFiles(files: Files, signal?: AbortSignal, beforeApply?: () => Promise<void>) {
    const promptFile = files[promptFilePath]
    if (promptFile == null) throw new Error(`Guided course requires ${promptFilePath}`)
    const [{ entrypoint }, prompt] = await Promise.all([
      readGuidedCourseConfig(files, signal),
      toText(promptFile, signal)
    ])
    signal?.throwIfAborted()
    await beforeApply?.()
    signal?.throwIfAborted()
    this.setEntrypoint(entrypoint)
    this.setPrompt(prompt)
  }

  private exportFilesWithoutMemo(): Files {
    const config: RawGuidedCourseConfig = { entrypoint: this.entrypoint }
    return {
      [configFilePath]: fromConfig(configFilePath, config),
      [promptFilePath]: fromText(promptFilePath, this.prompt)
    }
  }

  private exportFilesComputed: ComputedRef<Files>
  exportFiles() {
    return toValue(this.exportFilesComputed)
  }

  export(signal?: AbortSignal): Promise<ProjectSerialized> {
    return this.mutex.runExclusive(() => {
      signal?.throwIfAborted()
      return { metadata: { ...this.metadata, type: this.type }, files: this.exportFiles() }
    })
  }
}
