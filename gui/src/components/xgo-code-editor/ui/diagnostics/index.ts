import { debounce } from 'lodash'
import { shallowRef, watch } from 'vue'
import { Disposable } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import { TaskManager } from '@/utils/task'
import type { Files } from '@/models/common/file'
import { getCodeFilePath } from '../../common'
import type { ProvidedDiagnostic } from '../../diagnostics'
import type { TextDocument } from '../../text-document'
import type { monaco } from '../../monaco'
import type { CodeEditorUIController } from '../code-editor-ui'
import { mapBaselineDiagnostics, presentEditingDiagnostics } from './presentation'

export type { IDiagnosticsProvider, DiagnosticsContext } from '../../diagnostics'

type Report = {
  diagnostics: ProvidedDiagnostic[]
  textDocument: TextDocument
  source: string
  files: Files
}
type EditingFeedback = {
  textDocument: TextDocument
  source: string
  diagnostics: ProvidedDiagnostic[]
  defer: boolean
}

export class DiagnosticsController extends Disposable {
  constructor(private ui: CodeEditorUIController) {
    super()
  }

  private diagnosticsMgr = new TaskManager(async (signal): Promise<Report | null> => {
    const provider = this.ui.codeEditor.diagnosticsProvider
    const textDocument = this.ui.activeTextDocument
    if (textDocument == null) return null
    const source = textDocument.getValue()
    const version = textDocument.monacoTextModel.getVersionId()
    const files = this.ui.project.exportFiles()
    if (this.ui.simpleMode) {
      const owner = this.ui.project.getCodeOwner(getCodeFilePath(textDocument.id.uri))
      if (owner?.getCode() !== source) throw new Cancelled('Project code is still synchronizing')
    }
    const diagnostics = await provider.provideDiagnostics({
      textDocument,
      signal,
      shareWorkspaceReport: this.ui.simpleMode
    })
    signal.throwIfAborted()
    if (
      this.ui.simpleMode &&
      (this.ui.codeEditor.diagnosticsProvider !== provider ||
        this.ui.activeTextDocument !== textDocument ||
        textDocument.monacoTextModel.getVersionId() !== version ||
        this.ui.project.exportFiles() !== files)
    )
      throw new Cancelled('Stale diagnostics')
    return { diagnostics, textDocument, source, files }
  }, true)

  private editingFeedback = shallowRef<EditingFeedback | null>(null)
  private refreshDiagnostics = debounce(() => this.diagnosticsMgr.start(), 100)

  get diagnostics() {
    const report = this.diagnosticsMgr.result.data
    if (!this.ui.simpleMode) return report?.diagnostics ?? null
    const document = this.ui.activeTextDocument
    if (document == null) return null
    const source = document.getValue()
    const feedback = this.editingFeedback.value
    if (feedback?.textDocument === document && feedback.source === source) {
      return feedback.diagnostics
    }
    return report?.textDocument === document && report.source === source ? report.diagnostics : null
  }

  /** Excludes the previous results retained for decorations while diagnostics refresh. */
  get currentDiagnostics() {
    const result = this.diagnosticsMgr.result.data
    if (result == null || result.textDocument !== this.ui.activeTextDocument) return null
    const { textDocument, files, source, diagnostics } = result
    const { project } = this.ui
    if (files !== project.exportFiles() || source !== textDocument.getValue()) return null
    const owner = project.getCodeOwner(getCodeFilePath(textDocument.id.uri))
    return owner?.getCode() === source ? diagnostics : null
  }

  reveal() {
    const feedback = this.editingFeedback.value
    if (feedback != null) {
      const report = this.currentDiagnostics
      // Keep the last visible errors while checking newer code, so a fixed error never flashes on blur.
      const released = { ...feedback, defer: false }
      this.editingFeedback.value = report == null ? released : this.presentFeedback(released, report)
    }
    this.refreshDiagnostics.cancel()
    void this.diagnosticsMgr.start()
  }

  private presentFeedback(feedback: EditingFeedback, report: ProvidedDiagnostic[]): EditingFeedback | null {
    const diagnostics = presentEditingDiagnostics(report, feedback.diagnostics, feedback.defer)
    return !feedback.defer && diagnostics === report ? null : { ...feedback, diagnostics }
  }

  private trackEdit(oldSource: string, source: string, event: monaco.editor.IModelContentChangedEvent) {
    const editor = this.ui.editor
    const document = this.ui.activeTextDocument
    if (document == null) {
      this.editingFeedback.value = null
      return
    }
    if (!event.isFlush && source === oldSource) return

    const previous = this.editingFeedback.value ?? this.diagnosticsMgr.result.data
    const diagnostics =
      previous?.textDocument === document && previous.source === oldSource
        ? previous.diagnostics.filter((d) => d.origin !== 'runtime')
        : []
    // Monaco orders changes from the end of the document to the beginning.
    const edits = event.changes.map(({ rangeOffset, rangeLength, text }) => ({
      start: rangeOffset,
      end: rangeOffset + rangeLength,
      text
    }))
    this.editingFeedback.value = {
      textDocument: document,
      source,
      defer: editor.hasTextFocus() && !event.isFlush,
      diagnostics: event.isFlush ? [] : mapBaselineDiagnostics(diagnostics, oldSource, source, edits)
    }
  }

  init() {
    const refresh = this.refreshDiagnostics
    this.addDisposer(() => refresh.cancel())
    this.addDisposer(() => this.diagnosticsMgr.stop())
    this.addDisposer(
      watch(
        () => this.ui.codeEditor.diagnosticsProvider,
        (provider, _, onCleanup) => {
          this.editingFeedback.value = null
          refresh()
          onCleanup(provider.on('didChangeDiagnostics', refresh))
        },
        { immediate: true }
      )
    )
    this.addDisposer(
      watch(
        () => [this.ui.project.exportFiles(), this.ui.activeTextDocument] as const,
        ([, document]) => {
          const feedback = this.editingFeedback.value
          if (feedback != null && feedback.textDocument !== document) this.editingFeedback.value = null
          refresh()
        },
        { immediate: true }
      )
    )
    if (!this.ui.simpleMode) return
    this.addDisposer(
      watch(
        () => this.diagnosticsMgr.result.data,
        (report) => {
          const feedback = this.editingFeedback.value
          if (report == null || feedback?.textDocument !== report.textDocument || feedback.source !== report.source)
            return
          this.editingFeedback.value = this.presentFeedback(feedback, report.diagnostics)
        },
        // Publish the filtered view and the report together, including when blur was waiting for this check.
        { flush: 'sync' }
      )
    )
    const editor = this.ui.editor
    let previousSource = editor.getValue()
    this.addDisposable(
      editor.onDidChangeModel(() => {
        this.editingFeedback.value = null
        previousSource = editor.getValue()
      })
    )
    this.addDisposable(
      editor.onDidChangeModelContent((event) => {
        const source = editor.getValue()
        this.trackEdit(previousSource, source, event)
        previousSource = source
      })
    )
    const finishEditing = () => {
      if (this.editingFeedback.value?.defer) this.reveal()
    }
    this.addDisposable(editor.onDidBlurEditorText(finishEditing))
    const codeInput = editor.getDomNode()
    if (codeInput != null) {
      // Some controls keep or restore Monaco's focus when clicked.
      codeInput.ownerDocument.addEventListener(
        'click',
        (event) => {
          if (!event.composedPath().includes(codeInput)) finishEditing()
        },
        { capture: true, signal: this.getSignal() }
      )
    }
    this.addDisposable(editor.onDidCompositionEnd(() => refresh()))
  }
}
