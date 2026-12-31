import { reactive } from 'vue'
import { z } from 'zod'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, toConfig, toText, type Files } from '../common/file'
import { Project } from '../project'

const configFilePath = 'index.json'
const promptFilePath = 'prompt.md'

const rawGuidedLessonConfigSchema = z.object({
  /** XBuilder route opened when the learner starts the lesson. */
  entrypoint: z.string()
})
type RawGuidedLessonConfig = z.infer<typeof rawGuidedLessonConfigSchema>

/** A lesson in which Copilot guides the learner from an author-selected starting page. */
export class GuidedLessonProject extends Project {
  readonly type = ProjectType.GuidedLesson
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

  constructor(key: string | null = null) {
    super(key)
    return reactive(this) as this
  }

  protected async loadFiles(files: Files, signal?: AbortSignal) {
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

  protected exportFiles(): Files {
    const config: RawGuidedLessonConfig = { entrypoint: this.entrypoint }
    return {
      [configFilePath]: fromConfig(configFilePath, config),
      [promptFilePath]: fromText(promptFilePath, this.prompt)
    }
  }
}
