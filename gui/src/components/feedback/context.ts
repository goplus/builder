import { z } from 'zod'

import { withTimeout } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import type { Lang } from '@/utils/i18n'
import { unicodeSafeSlice } from '@/utils/utils'
import type { UniversalUrl } from '@/apis/common'
import type { CloudProject } from '@/models/common/cloud/storage'
import { fullName, type GameProject } from '@/models/game/project'
import { RuntimeOutputKind, type RuntimeOutput } from '@/components/editor/game/runtime'
import { DiagnosticSeverity, getCodeFilePath, type CodeEditor } from '@/components/xgo-code-editor'
import { projectSnapshotUrlSchema, saveProjectSnapshot } from './project-snapshot'

const feedbackSourceSchema = z.enum(['profileMenu', 'copilotReply', 'copilotQuotaExceeded'])

/** Feature and entry point from which the Feedback form was opened. */
export type FeedbackSource = z.infer<typeof feedbackSourceSchema>

const projectContextSchema = z.object({
  /** Project identifier in the form of `owner/name`, null for unsaved projects */
  identifier: z.string().nullable(),
  displayName: z.string()
})
type ProjectContext = z.infer<typeof projectContextSchema>

const diagnosticContextSchema = z.object({
  file: z.string(),
  severity: z.nativeEnum(DiagnosticSeverity),
  line: z.number(),
  message: z.string()
})
type DiagnosticContext = z.infer<typeof diagnosticContextSchema>

const runtimeOutputContextSchema = z.object({
  time: z.string(),
  kind: z.nativeEnum(RuntimeOutputKind),
  file: z.string().nullable(),
  line: z.number().nullable(),
  message: z.string()
})
type RuntimeOutputContext = z.infer<typeof runtimeOutputContextSchema>

/**
 * Schema of the diagnostic information captured when the user submits Feedback.
 * Context is stored as submitted, so readers should parse it with this schema.
 */
export const feedbackContextSchema = z.object({
  source: feedbackSourceSchema,
  page: z.object({
    path: z.string(),
    language: z.enum(['en', 'zh'])
  }),
  project: projectContextSchema.optional(),
  diagnostics: z.array(diagnosticContextSchema).optional(),
  runtimeOutputs: z.array(runtimeOutputContextSchema).optional(),
  projectSnapshotUrl: projectSnapshotUrlSchema.optional()
})

type FeedbackContext = z.infer<typeof feedbackContextSchema>

const maxDiagnostics = 50
const maxRuntimeOutputs = 50
// Keep a few long messages from using up the size budget.
const maxTextLength = 500
const diagnosticsTimeout = 3_000 // ms
const projectSnapshotTimeout = 30_000 // ms
const optionalContextKeys = ['project', 'diagnostics', 'runtimeOutputs', 'projectSnapshotUrl'] as const

// U+0000 is removed because the server cannot store it in JSON text.
function toContextText(text: string) {
  return unicodeSafeSlice(text.replaceAll('\0', ''), 0, maxTextLength)
}

/** Size of the JSON-encoded value in bytes */
export function getEncodedSize(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

/** Drops the largest optional items until the encoded Context fits within `maxSize`. */
function fitContextSize(context: FeedbackContext, maxSize: number) {
  if (getEncodedSize(context) <= maxSize) return
  const items = optionalContextKeys
    .filter((key) => context[key] != null)
    .map((key) => ({ key, size: getEncodedSize(context[key]) }))
    .sort((a, b) => b.size - a.size)
  for (const { key } of items) {
    delete context[key]
    if (getEncodedSize(context) <= maxSize) return
  }
}

function getProjectContext(project: GameProject, cloudProject: CloudProject | null): ProjectContext {
  return {
    identifier: cloudProject != null ? fullName(cloudProject.projectData.owner, cloudProject.projectData.name) : null,
    displayName: project.displayName
  }
}

async function getDiagnosticsContext(codeEditor: CodeEditor): Promise<DiagnosticContext[]> {
  const { items } = await withTimeout(diagnosticsTimeout, (signal) => codeEditor.diagnosticWorkspace(signal))
  return items
    .flatMap((item) =>
      item.diagnostics.map((diagnostic) => ({
        file: getCodeFilePath(item.textDocument.uri),
        severity: diagnostic.severity,
        line: diagnostic.range.start.line,
        message: toContextText(diagnostic.message)
      }))
    )
    .slice(0, maxDiagnostics)
}

async function captureProjectSnapshot(project: GameProject): Promise<UniversalUrl | null> {
  try {
    // Export without waiting for in-progress edits, so the snapshot matches what the user sees when submitting.
    const files = project.exportFiles()
    return await withTimeout(projectSnapshotTimeout, (signal) => saveProjectSnapshot(files, signal))
  } catch (e) {
    // Project Snapshot is optional, Feedback can still be submitted without it.
    capture(e, 'failed to capture project snapshot for feedback')
    return null
  }
}

function getRuntimeOutputsContext(outputs: readonly RuntimeOutput[]): RuntimeOutputContext[] {
  return outputs.slice(-maxRuntimeOutputs).map((output) => ({
    time: new Date(output.time).toISOString(),
    kind: output.kind,
    file: output.source != null ? getCodeFilePath(output.source.textDocument.uri) : null,
    line: output.source != null ? output.source.range.start.line : null,
    message: toContextText(output.message)
  }))
}

export interface FeedbackEditorContext {
  project: GameProject
  cloudProject: CloudProject | null
  outputs: readonly RuntimeOutput[]
  codeEditor: CodeEditor | null
}

export async function captureFeedbackContext({
  source,
  path,
  language,
  editorCtx,
  maxSize
}: {
  source: FeedbackSource
  /** Full path of the current page */
  path: string
  language: Lang
  /** Editor information to include in feedback, or null if unavailable. */
  editorCtx: FeedbackEditorContext | null
  /** Maximum size of the JSON-encoded Context in bytes */
  maxSize: number
}): Promise<FeedbackContext> {
  const context: FeedbackContext = {
    source,
    page: { path, language }
  }
  // Start saving the snapshot first, so it runs in parallel with collecting diagnostics.
  const projectSnapshotUrlPromise = editorCtx != null ? captureProjectSnapshot(editorCtx.project) : null
  if (editorCtx != null) {
    context.project = getProjectContext(editorCtx.project, editorCtx.cloudProject)
    const runtimeOutputs = getRuntimeOutputsContext(editorCtx.outputs)
    if (runtimeOutputs.length > 0) context.runtimeOutputs = runtimeOutputs
  }
  if (editorCtx?.codeEditor != null) {
    try {
      const diagnostics = await getDiagnosticsContext(editorCtx.codeEditor)
      if (diagnostics.length > 0) context.diagnostics = diagnostics
    } catch (e) {
      // Diagnostics are optional, Feedback can still be submitted without them.
      capture(e, 'failed to capture diagnostics for feedback')
    }
  }
  const projectSnapshotUrl = await projectSnapshotUrlPromise
  if (projectSnapshotUrl != null) context.projectSnapshotUrl = projectSnapshotUrl
  fitContextSize(context, maxSize)
  return context
}
