import dayjs from 'dayjs'
import { z } from 'zod'
import { onScopeDispose, watch } from 'vue'
import { useCopilot } from '@/components/copilot/context'
import { codeFilePathSchema, parseProjectIdentifier, projectIdentifierSchema } from '@/components/copilot/common'
import { type CodeOperations, type ICopilotContextProvider, type ToolDefinition } from '@/components/copilot/copilot'
import { skillSpxProject, skillXgoLanguage } from '@/components/copilot/skills/built-in'
import { cloudHelpers, type CloudHelpers } from '@/models/common/cloud'
import { GameProject } from '@/models/game/project'
import type { Sprite } from '@/models/game/sprite'
import { ActionException, Cancelled } from '@/utils/exception'
import { Disposable } from '@/utils/disposable'
import type { Position, Selection } from '@/components/xgo-code-editor/common'
import { useGameEditorContext } from '../EditorContextProvider.vue'
import { EditMode, type GameEditorContext } from '../editor-state'
import {
  CodeEditor,
  getCodeFilePath,
  getTextDocumentId,
  isSelectionEmpty,
  textDocumentId2CodeFileName,
  useCodeEditor
} from '../spx-code-editor'
import * as codeLink from './CodeLink'
import * as codeChange from './CodeChange.vue'
import CodeBlock from './CodeBlock.vue'

class Retriever {
  constructor(
    private editorCtx: GameEditorContext,
    private helpers: CloudHelpers
  ) {}

  async getProject(project: string | undefined, signal?: AbortSignal): Promise<GameProject> {
    const currentProject = this.editorCtx.project
    if (project == null) {
      return currentProject
    }
    const { owner, name } = parseProjectIdentifier(project)
    if (currentProject != null && currentProject.owner === owner && currentProject.name === name) {
      return currentProject
    }
    const loadedProject = new GameProject()
    const serialized = await this.helpers.load(owner, name, true, signal)
    await loadedProject.load(serialized)
    return loadedProject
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
    const loadedProject = await this.retriever.getProject(project, signal)
    const { owner, remixedFrom, visibility, description, instructions } = loadedProject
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
    const loadedProject = await this.retriever.getProject(project, signal)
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
    const loadedProject = await this.retriever.getProject(project, signal)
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
    const loadedProject = await this.retriever.getProject(project, signal)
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

export function getProjectContext(project: GameProject) {
  const identity =
    project.owner != null && project.name != null
      ? `The user is now working on project: ${project.displayName} (${project.owner}/${project.name})`
      : 'The user is now working on an unsaved project that has no owner or name. When calling project tools, omit the `project` parameter to use this project.'
  return `# Current project
${identity}
Class framework ID: spx
## Project content
${getProjectContent(project)}`
}

class ProjectContextProvider implements ICopilotContextProvider {
  constructor(private editorCtx: GameEditorContext) {}

  provideContext(): string {
    return getProjectContext(this.editorCtx.project)
  }
}

class SpriteContextProvider implements ICopilotContextProvider {
  constructor(private editorCtx: GameEditorContext) {}

  provideContext(): string {
    const sprite = this.editorCtx.state.selectedSprite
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
    private editorCtx: GameEditorContext,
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
      otherFilesHidden: this.editorCtx.state.selectedEditMode === EditMode.Simple
    })
  }
}

class RuntimeContextProvider implements ICopilotContextProvider {
  constructor(private editorCtx: GameEditorContext) {}

  provideContext(): string {
    const runtime = this.editorCtx.state.runtime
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

function useCodeOperations(ctx: GameEditorContext, editor: CodeEditor, signal: AbortSignal): CodeOperations {
  const { state } = ctx
  const copilot = useCopilot()
  const writable = () =>
    !signal.aborted && !state.codeReadOnly && copilot.currentSession?.topic.codeHelperEnabled !== false
  function visible() {
    if (state.selectedEditMode === EditMode.Simple) return state.selectedSprite != null
    if (state.selectedEditMode !== EditMode.Default) return false
    const selected = state.selected
    return (selected.type === 'stage' ? selected.stageSelected : selected.spriteSelected)?.type === 'code'
  }
  return {
    signal,
    get canInsert() {
      return writable() && visible()
    },
    async insert(code) {
      const ui = editor.getAttachedUI()
      const doc = ui?.activeTextDocument
      if (ui == null || doc == null) throw new Cancelled()
      const source = doc.getValue()
      const owner = editor.project.getCodeOwner(getCodeFilePath(doc.id.uri))
      await editor.history.doAction(
        { name: { en: 'Insert code', zh: '插入代码' } },
        () => ui.insertBlockText(code),
        () => {
          if (
            !this.canInsert ||
            editor.getAttachedUI() !== ui ||
            ui.activeTextDocument !== doc ||
            owner?.getCode() !== source ||
            doc.getValue() !== source
          )
            throw new Cancelled()
        }
      )
    },
    bind() {
      // A card can mount long after the response, or remount when the panel reopens.
      const files = new Map<string, { id: string; source: string }>()
      for (const path of editor.project.getCodeFiles()) {
        const owner = editor.project.getCodeOwner(path)
        if (owner != null) files.set(path, { id: owner.id, source: owner.getCode() })
      }
      return {
        get writable() {
          return writable()
        },
        open(file, location) {
          const original = files.get(file)
          if (signal.aborted || original == null || original.id !== editor.project.getCodeOwner(file)?.id) return
          editor.getAttachedUI()?.open(getTextDocumentId(file), location)
        },
        change(file, line, count) {
          const base = files.get(file)
          if (base == null || !Number.isInteger(line) || !Number.isInteger(count) || line < 1 || count < 0) return null
          const lines = base.source.split('\n')
          if (line + count > lines.length + 1) return null
          const range = { start: { line, column: 1 }, end: { line: line + count, column: 1 } }
          const id = getTextDocumentId(file)
          const removed = lines.slice(line - 1, line - 1 + count).join('\n')
          const original = count > 0 && line + count <= lines.length ? removed + '\n' : removed
          return {
            original,
            async apply(code) {
              const doc = editor.getTextDocument(id)
              if (doc == null) throw new Cancelled()
              await editor.history.doAction(
                { name: { en: 'Apply code change', zh: '应用代码更改' } },
                () => doc.pushEdits([{ range, newText: code }]),
                () => {
                  if (!writable() || editor.getTextDocument(id) !== doc) throw new Cancelled()
                  const owner = editor.project.getCodeOwner(file)
                  const source = doc.getValue()
                  // A pure insertion has no original text to compare at its position.
                  const changed = original === '' ? source !== base.source : doc.getValueInRange(range) !== original
                  if (owner?.id !== base.id || owner.getCode() !== source || changed)
                    throw new ActionException(null, { en: 'The original code has changed', zh: '原代码已被更改' })
                }
              )
            }
          }
        }
      }
    }
  }
}

/** Set up Copilot for SPX Editor, including registering tools and context providers. */
export function useSpxEditorCopilot(): void {
  const d = new Disposable()
  onScopeDispose(() => d.dispose())

  const copilot = useCopilot()
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const retriever = new Retriever(editorCtx, cloudHelpers)
  d.disposeOnSignal(codeEditor.getSignal())
  d.disposeOnSignal(editorCtx.editing.getSignal())
  copilot.registerCodeOperations(useCodeOperations(editorCtx, codeEditor, d.getSignal()))

  d.addDisposer(copilot.registerMarkdownElements({ codeBlock: CodeBlock }))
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
      component: codeLink.default
    })
  )
  d.addDisposer(
    copilot.registerCustomElement({
      tagName: codeChange.tagName,
      description: codeChange.detailedDescription,
      attributes: codeChange.attributes,
      isRaw: codeChange.isRaw,
      component: codeChange.default
    })
  )
  d.addDisposer(copilot.registerContextProvider(new ProjectContextProvider(editorCtx)))
  d.addDisposer(copilot.registerContextProvider(new SpriteContextProvider(editorCtx)))
  d.addDisposer(copilot.registerContextProvider(new CodeContextProvider(editorCtx, codeEditor)))
  d.addDisposer(copilot.registerContextProvider(new RuntimeContextProvider(editorCtx)))
  d.addDisposer(
    copilot.registerContextProvider({
      providePreloadSkills() {
        return [skillXgoLanguage, skillSpxProject]
      }
    })
  )

  watch(
    () => editorCtx.state.runtime,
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
