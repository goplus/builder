import dayjs from 'dayjs'
import { z } from 'zod'
import { defineComponent, h, onScopeDispose, watch, type Component } from 'vue'
import { Disposable } from '@/utils/disposable'
import { FS } from '@/models/common/fs'
import type { CloudRecord } from '@/models/common/cloud/storage'
import { useCloudStorage, type CloudStorage } from '@/stores/cloud'
import { cloudKey } from '@/models/project'
import { GameProject } from '@/models/game/project'
import type { Sprite } from '@/models/game/sprite'
import { useCopilot } from '@/components/copilot/context'
import { codeFilePathSchema, parseProjectIdentifier, projectIdentifierSchema } from '@/components/copilot/common'
import type { ICopilotContextProvider, ToolDefinition } from '@/components/copilot/copilot'
import { skillSpxProject, skillXgoLanguage } from '@/components/copilot/skills/built-in'
import type { Position, Selection } from '@/components/xgo-code-editor/common'
import GameEditorStateProvider, { useGameEditorState } from '../GameEditorStateProvider.vue'
import { EditMode, type GameEditorState } from '../editor-state'
import {
  CodeEditor,
  getCodeFilePath,
  isSelectionEmpty,
  textDocumentId2CodeFileName,
  useCodeEditor,
  useProvideCodeEditor
} from '../spx-code-editor'
import * as codeLink from './CodeLink'
import * as codeChange from './CodeChange.vue'
import CodeBlock from './CodeBlock.vue'

class Retriever {
  constructor(
    private editorState: GameEditorState,
    private cloudStorage: CloudStorage
  ) {}

  async getProject(project: string | undefined, signal?: AbortSignal) {
    const cloudRecord = this.editorState.cloudRecord
    const currentProject = this.editorState.project
    if (project == null) {
      return { project: currentProject, cloudRecord }
    }
    const { owner, name } = parseProjectIdentifier(project)
    if (cloudRecord?.data.owner === owner && cloudRecord.data.name === name) {
      return { project: currentProject, cloudRecord }
    }
    const loadedRecord = await this.cloudStorage.open(owner, name, signal)
    const loadedProject = new GameProject(new FS(), cloudKey(loadedRecord.data.id))
    await loadedProject.load(await loadedRecord.read())
    return { project: loadedProject, cloudRecord: loadedRecord }
  }
}

function countLines(code: string) {
  return code.split(/\r?\n/).length
}

function getProjectContent(project: GameProject) {
  const physics = project.stage.physics
  return `\
### Sprites (num: ${project.sprites.length})
${project.sprites.map((sprite) => `- ${sprite.name}`).join('\n')}
### Sounds (num: ${project.sounds.length})
${project.sounds.map((sound) => `- ${sound.name}`).join('\n')}
### Backdrops (num: ${project.stage.backdrops.length})
${project.stage.backdrops.map((backdrop) => `- ${backdrop.name}`).join('\n')}
### Widgets (num: ${project.stage.widgets.length})
${project.stage.widgets.map((widget) => `- ${widget.name}`).join('\n')}
### Physics: ${physics.enabled ? 'Enabled' : 'Disabled'}
### Code files
- \`${project.stage.codeFilePath}\` (stage, ${countLines(project.stage.code)} lines)
${project.sprites.map((sprite) => `- \`${sprite.codeFilePath}\` (${countLines(sprite.code)} lines)`).join('\n')}`
}

function getSpriteContent(sprite: Sprite) {
  return {
    name: sprite.name,
    costumes: sprite.costumes.map((costume) => costume.name),
    animations: sprite.animations.map((animation) => animation.name),
    heading: sprite.heading,
    x: sprite.x,
    y: sprite.y,
    size: sprite.size,
    rotationStyle: sprite.rotationStyle,
    visible: sprite.visible,
    codeLinesNum: countLines(sprite.code)
  }
}

type LineRangeParams = {
  lineStart?: number
  lineEnd?: number
}

function processCode(code: string, { lineStart = 1, lineEnd }: LineRangeParams) {
  const allLines = code.split(/\r?\n/)
  const sampledLines = allLines.slice(lineStart - 1, lineEnd).reduce<Record<string, string>>((result, line, index) => {
    result[index + lineStart] = line
    return result
  }, {})
  return {
    lineCount: allLines.length,
    sampledLines
  }
}

const getProjectMetadataParamsSchema = z.object({
  project: projectIdentifierSchema
})

class GetProjectMetadataTool implements ToolDefinition {
  name = 'get_project_metadata'
  description = 'Get metadata of a project.'
  parameters = getProjectMetadataParamsSchema

  constructor(private retriever: Retriever) {}

  async implementation({ project }: z.infer<typeof getProjectMetadataParamsSchema>, signal?: AbortSignal) {
    const { project: loadedProject, cloudRecord } = await this.retriever.getProject(project, signal)
    const { description, instructions } = loadedProject
    const { owner, remixedFrom, visibility } = cloudRecord?.data ?? {}
    return { owner, remixedFrom, visibility, description, instructions }
  }
}

const getProjectContentParamsSchema = z.object({
  project: projectIdentifierSchema
})

class GetProjectContentTool implements ToolDefinition {
  name = 'get_project_content'
  description = 'Get content of a project.'
  parameters = getProjectContentParamsSchema

  constructor(private retriever: Retriever) {}

  async implementation({ project }: z.infer<typeof getProjectContentParamsSchema>, signal?: AbortSignal) {
    const { project: loadedProject } = await this.retriever.getProject(project, signal)
    return getProjectContent(loadedProject)
  }
}

const getSpriteContentParamsSchema = z.object({
  project: projectIdentifierSchema,
  spriteName: z.string().describe('Name of the sprite')
})

class GetSpriteContentTool implements ToolDefinition {
  name = 'get_sprite_content'
  description = 'Get content of a sprite in a project.'
  parameters = getSpriteContentParamsSchema

  constructor(private retriever: Retriever) {}

  async implementation({ project, spriteName }: z.infer<typeof getSpriteContentParamsSchema>, signal?: AbortSignal) {
    const { project: loadedProject } = await this.retriever.getProject(project, signal)
    const sprite = loadedProject.sprites.find((item) => item.name === spriteName)
    if (sprite == null) throw new Error(`Sprite "${spriteName}" not found in project "${project}"`)
    return getSpriteContent(sprite)
  }
}

const lineStartSchema = z.number().default(1).describe('Line number to start from, 1-based')
const lineEndSchema = z.number().optional().describe('Line number to end at, 1-based')

const getProjectCodeParamsSchema = z.object({
  project: projectIdentifierSchema,
  file: codeFilePathSchema,
  lineStart: lineStartSchema,
  lineEnd: lineEndSchema
})

const getProjectCodeToolName = 'get_project_code'

class GetProjectCodeTool implements ToolDefinition {
  name = getProjectCodeToolName
  description =
    'Get code content of a file in project. Use it to read the code of the stage or of a sprite whose code is not in the context, for example to see which functions and variables it defines.'
  parameters = getProjectCodeParamsSchema

  constructor(private retriever: Retriever) {}

  async implementation(
    { project, file, lineStart, lineEnd }: z.infer<typeof getProjectCodeParamsSchema>,
    signal?: AbortSignal
  ) {
    const { project: loadedProject } = await this.retriever.getProject(project, signal)
    if (loadedProject.stage.codeFilePath === file) return processCode(loadedProject.stage.code, { lineStart, lineEnd })
    const sprite = loadedProject.sprites.find((item) => item.codeFilePath === file)
    if (sprite == null) throw new Error(`Code file ${file} not found in project ${project}`)
    return processCode(sprite.code, { lineStart, lineEnd })
  }
}

const getCodeDiagnosticsParamsSchema = z.object({})

class GetCodeDiagnosticsTool implements ToolDefinition {
  name = 'get_code_diagnostics'
  description = 'Get code diagnostics (errors or warnings) of current editing project.'
  parameters = getCodeDiagnosticsParamsSchema

  constructor(private codeEditor: CodeEditor) {}

  async implementation(_: z.infer<typeof getCodeDiagnosticsParamsSchema>, signal?: AbortSignal) {
    return this.codeEditor.diagnosticWorkspace(signal)
  }
}

export function getProjectContext(project: GameProject, cloudRecord?: CloudRecord | null) {
  const identity =
    cloudRecord != null
      ? `The user is now working on project: ${project.displayName} (${cloudRecord.data.owner}/${cloudRecord.data.name})`
      : 'The user is now working on an unsaved project that has no owner or name. When calling project tools, omit the `project` parameter to use this project.'
  return `# Current project
${identity}
Class framework ID: spx
## Project content
${getProjectContent(project)}`
}

class ProjectContextProvider implements ICopilotContextProvider {
  constructor(private editorState: GameEditorState) {}

  provideContext(): string {
    return getProjectContext(this.editorState.project, this.editorState.cloudRecord)
  }
}

class SpriteContextProvider implements ICopilotContextProvider {
  constructor(private editorState: GameEditorState) {}

  provideContext(): string {
    const sprite = this.editorState.selectedSprite
    if (sprite == null) return ''
    return `# Current sprite content
${JSON.stringify(getSpriteContent(sprite))}`
  }
}

export type CodeContextParams = {
  codeFilePath: string
  code: string
  cursorPosition: Position | null
  selection: Selection | null
  /** Whether the editor keeps the user on this file, with no way to open other code files. */
  otherFilesHidden: boolean
}

/** Number of lines included before and after the cursor line. */
const codeContextLinesAround = 10

export function getCodeContext({ codeFilePath, code, cursorPosition, selection, otherFilesHidden }: CodeContextParams) {
  const cursorPositionStr =
    cursorPosition == null ? 'None' : `Line ${cursorPosition.line}, Column ${cursorPosition.column}`
  const selectionStr =
    selection == null || isSelectionEmpty(selection)
      ? 'None'
      : `From Line ${selection.start.line}, Column ${selection.start.column} to Line ${selection.position.line}, Column ${selection.position.column}`
  const lineStart = Math.max((cursorPosition?.line ?? 1) - codeContextLinesAround, 1)
  const sampled = processCode(code, { lineStart, lineEnd: lineStart + codeContextLinesAround * 2 })
  const lineEnd = Math.min(lineStart + codeContextLinesAround * 2, sampled.lineCount)
  const range = lineStart === 1 && lineEnd === sampled.lineCount ? 'the whole file' : `lines ${lineStart}-${lineEnd}`
  const lines = [
    '# Current code',
    `The user is now viewing / editing code of file \`${codeFilePath}\`. Cursor position: ${cursorPositionStr}. Selection: ${selectionStr}.`
  ]
  if (otherFilesHidden) {
    lines.push(
      'The editor keeps the user on this file: they cannot open the code of other sprites or the stage, so do not ask them to look at or change those files.'
    )
  }
  lines.push(
    `Code content of \`${codeFilePath}\` (${range}; \`lineCount\` is the number of lines in the file):`,
    JSON.stringify(sampled),
    'Other code of the project is not in this context. If the question depends on code you have not seen and a tool for reading code is available, read the code yourself before replying instead of asking the user to look it up.'
  )
  return lines.join('\n')
}

class CodeContextProvider implements ICopilotContextProvider {
  constructor(
    private editorState: GameEditorState,
    private codeEditor: CodeEditor
  ) {}

  provideContext(): string {
    const codeEditorUI = this.codeEditor.getAttachedUI()
    if (codeEditorUI == null) return ''
    const { activeTextDocument, cursorPosition, selection } = codeEditorUI
    if (activeTextDocument == null) return ''
    return getCodeContext({
      codeFilePath: getCodeFilePath(activeTextDocument.id.uri),
      code: activeTextDocument.getValue(),
      cursorPosition,
      selection,
      otherFilesHidden: this.editorState.selectedEditMode === EditMode.Simple
    })
  }
}

class RuntimeContextProvider implements ICopilotContextProvider {
  constructor(private editorState: GameEditorState) {}

  provideContext(): string {
    const runtime = this.editorState.runtime
    const outputs = runtime.outputSnapshot
    if (outputs.length === 0) return ''
    const recentOutputs = outputs.slice(-50)
    const outputsStr = recentOutputs
      .map((output) => {
        const time = dayjs(output.time).format('HH:mm:ss.SSS')
        const kindStr = output.kind === 'error' ? 'ERROR' : 'LOG'
        const sourceStr = output.source
          ? ` [${textDocumentId2CodeFileName(output.source.textDocument).en}:${output.source.range.start.line}]`
          : ''
        return `[${time}] ${kindStr}${sourceStr}: ${output.message.trim()}`
      })
      .join('\n')
    return `# Game runtime output
Recent game runtime outputs (last ${recentOutputs.length} of ${outputs.length}):
${outputsStr}`
  }
}

/** Set up Copilot for SPX Editor, including registering tools and context providers. */
export function useSpxEditorCopilot(): void {
  const d = new Disposable()
  onScopeDispose(() => d.dispose())

  const copilot = useCopilot()
  const editorState = useGameEditorState()
  const codeEditor = useCodeEditor()
  const retriever = new Retriever(editorState, useCloudStorage())
  d.disposeOnSignal(codeEditor.getSignal())
  d.disposeOnSignal(editorState.getSignal())
  if (d.isDisposed) return

  function withEditor(component: Component) {
    return defineComponent({
      // Markdown uses the component's props to allow attributes on custom elements.
      props: 'props' in component ? component.props : undefined,
      setup(props, { slots }) {
        useProvideCodeEditor(() => codeEditor)
        return () => h(GameEditorStateProvider, { state: editorState }, () => h(component, props, slots))
      }
    })
  }

  d.addDisposer(copilot.registerMarkdownElements({ codeBlock: withEditor(CodeBlock) }))
  d.addDisposer(copilot.registerTool(new GetProjectMetadataTool(retriever)))
  d.addDisposer(copilot.registerTool(new GetProjectContentTool(retriever)))
  d.addDisposer(copilot.registerTool(new GetSpriteContentTool(retriever)))
  d.addDisposer(copilot.registerTool(new GetProjectCodeTool(retriever)))
  d.addDisposer(copilot.registerTool(new GetCodeDiagnosticsTool(codeEditor)))
  d.addDisposer(
    copilot.registerCustomElement({
      tagName: codeLink.tagName,
      description: codeLink.detailedDescription,
      attributes: codeLink.attributes,
      isRaw: codeLink.isRaw,
      component: withEditor(codeLink.default)
    })
  )
  d.addDisposer(
    copilot.registerCustomElement({
      tagName: codeChange.tagName,
      description: codeChange.detailedDescription,
      attributes: codeChange.attributes,
      isRaw: codeChange.isRaw,
      component: withEditor(codeChange.default)
    })
  )
  d.addDisposer(copilot.registerContextProvider(new ProjectContextProvider(editorState)))
  d.addDisposer(copilot.registerContextProvider(new SpriteContextProvider(editorState)))
  d.addDisposer(copilot.registerContextProvider(new CodeContextProvider(editorState, codeEditor)))
  d.addDisposer(copilot.registerContextProvider(new RuntimeContextProvider(editorState)))
  d.addDisposer(
    copilot.registerContextProvider({
      providePreloadSkills() {
        return [skillXgoLanguage, skillSpxProject]
      }
    })
  )

  watch(
    () => editorState.runtime,
    (editorRuntime, _, onCleanup) => {
      const unlisten = editorRuntime.on('didExit', (code) => {
        if (code !== 0) return
        copilot.notifyUserEvent({ en: 'Game exited with code 0', zh: '游戏正常退出' }, `Game exited with code ${code}`)
      })
      onCleanup(unlisten)
    },
    { immediate: true }
  )
}
