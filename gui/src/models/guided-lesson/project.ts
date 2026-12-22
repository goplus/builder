import { isEqual } from 'lodash'
import { reactive } from 'vue'
import { z } from 'zod'
import { ProjectType } from '@/apis/project'
import { fromText, toText, type Files } from '../common/file'
import { ConfigFile, readConfig, writeConfig, TextSource, addFiles, supportingFiles } from '../common/source'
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

  private source: ConfigFile<RawGuidedLessonConfig> | null = null
  private script: TextSource | null = null
  private supporting: Files = {}

  protected async loadFiles(files: Files, signal?: AbortSignal) {
    const index = files[configFilePath]
    const promptFile = files[promptFilePath]
    if (index == null || promptFile == null)
      throw new Error(`Guided lesson requires ${configFilePath} and ${promptFilePath}`)
    const [source, prompt] = await Promise.all([
      readConfig<RawGuidedLessonConfig>(index, signal),
      toText(promptFile, signal)
    ])
    const { entrypoint } = rawGuidedLessonConfigSchema.parse(source.config)
    const supporting = supportingFiles(files, { [configFilePath]: index, [promptFilePath]: promptFile })
    // A metadata-only XBP import creates new File objects. Compare the two loaded documents
    // byte for byte so formatting and unknown fields still count, without reading other files.
    if (entrypoint === this.entrypoint && prompt === this.prompt) {
      const current = this.export().files
      if (
        Object.keys(supporting).length === Object.keys(this.supporting).length &&
        Object.keys(supporting).every((path) => supporting[path] === this.supporting[path]) &&
        isEqual(await index.arrayBuffer(signal), await current[configFilePath]!.arrayBuffer(signal)) &&
        isEqual(await promptFile.arrayBuffer(signal), await current[promptFilePath]!.arrayBuffer(signal))
      ) {
        signal?.throwIfAborted()
        return
      }
    }
    signal?.throwIfAborted()
    this.setEntrypoint(entrypoint)
    this.setPrompt(prompt)
    this.script = new TextSource(promptFile, prompt)
    this.source = source.bind({ entrypoint })
    this.supporting = supporting
  }

  protected exportFiles(): Files {
    const config: RawGuidedLessonConfig = { entrypoint: this.entrypoint }
    return addFiles(
      {
        [configFilePath]: writeConfig(configFilePath, config, this.source),
        [promptFilePath]: this.script?.export(promptFilePath, this.prompt) ?? fromText(promptFilePath, this.prompt)
      },
      this.supporting
    )
  }
}
