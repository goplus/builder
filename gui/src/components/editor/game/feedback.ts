import { toValue, type WatchSource } from 'vue'
import { withTimeout } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import { unicodeSafeSlice } from '@/utils/utils'
import type { ProjectIdentifier } from '@/utils/project-route'
import { fullName, type GameProject } from '@/models/game/project'
import { useRegisterFeedbackContextCollector } from '@/components/feedback'
import type { FeedbackContextInput } from '@/components/feedback/context'
import { getCodeFilePath, type CodeEditor } from '@/components/xgo-code-editor'
import type { GameEditorState } from './editor-state'
import type { RuntimeOutput } from './editor-state/runtime'

const diagnosticsTimeout = 3_000 // ms
const maxDiagnostics = 50
const maxRuntimeOutputs = 50
// Keep a few long messages from using up the size budget.
const maxTextLength = 500

// U+0000 is removed because the server cannot store it in JSON text.
function toContextText(text: string) {
  return unicodeSafeSlice(text.replaceAll('\0', ''), 0, maxTextLength)
}

async function collectDiagnostics(codeEditor: CodeEditor) {
  try {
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
  } catch (e) {
    capture(e, 'failed to capture diagnostics for feedback')
    return []
  }
}

/** Capture the current game before the user can switch projects. Uploading is deferred to submission. */
export async function collectGameEditorFeedbackContext(
  project: GameProject,
  outputs: readonly RuntimeOutput[],
  codeEditor: CodeEditor | null,
  identity?: ProjectIdentifier | null
): Promise<FeedbackContextInput> {
  const input: FeedbackContextInput = {
    project: {
      identifier: identity ? fullName(identity.owner, identity.name) : null,
      displayName: project.displayName
    }
  }
  try {
    input.files = project.export().files
  } catch (e) {
    capture(e, 'failed to export project snapshot for feedback')
  }
  if (outputs.length > 0) {
    input.runtimeOutputs = outputs.slice(-maxRuntimeOutputs).map((output) => ({
      time: new Date(output.time).toISOString(),
      kind: output.kind,
      file: output.source != null ? getCodeFilePath(output.source.textDocument.uri) : null,
      line: output.source != null ? output.source.range.start.line : null,
      message: toContextText(output.message)
    }))
  }
  if (codeEditor != null) {
    const diagnostics = await collectDiagnostics(codeEditor)
    if (diagnostics.length > 0) input.diagnostics = diagnostics
  }
  return input
}

export function useRegisterGameEditorFeedbackContextCollector(
  state: WatchSource<GameEditorState | null>,
  codeEditor: WatchSource<CodeEditor | null>
) {
  useRegisterFeedbackContextCollector({
    async collect() {
      const editor = toValue(state)
      if (editor == null) return null
      return collectGameEditorFeedbackContext(
        editor.project,
        editor.runtime.outputSnapshot,
        toValue(codeEditor),
        editor.cloudRecord?.data
      )
    }
  })
}
