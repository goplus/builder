<script lang="ts">
export type CodeEditorUICtx = {
  ui: CodeEditorUIController
}
const codeEditorUICtxInjectionKey: InjectionKey<CodeEditorUICtx> = Symbol('code-editor-ui-ctx')
export function useCodeEditorUICtx() {
  const ctx = inject(codeEditorUICtxInjectionKey)
  if (ctx == null) throw new Error('useCodeEditorUICtx should be called inside of CodeEditorUI')
  return ctx
}
</script>

<script setup lang="ts">
import { throttle } from 'lodash'
import { type InjectionKey, inject, provide, ref, watchEffect, shallowRef, watch, computed } from 'vue'
import { computedShallowReactive, untilNotNull, untilTaskScheduled } from '@/utils/utils'
import { getCleanupSignal } from '@/utils/disposable'
import { useContentSize } from '@/utils/dom'
import { useRegisterLoading } from '@/utils/readiness'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { getXGoIdentifierNameTip, validateXGoIdentifierName } from '@/utils/xgo'
import { theme, tabSize, insertSpaces } from '@/utils/xgo/highlighter'
import { providePopupContainer, useModal } from '@/components/ui'
import RenameModal from '@/components/common/RenameModal.vue'
import { useCodeEditor } from '../context'
import { getDdiDragData, getTextDocumentId, type Position, type Range, type TextDocumentIdentifier } from '../common'
import { type MonacoEditor, type monaco } from '../monaco'
import { fromMonacoPosition } from './common'
import { CodeEditorUIController } from './code-editor-ui'
import MonacoEditorComp from './MonacoEditor.vue'
import APIReferenceUI from './api-reference/APIReferenceUI.vue'
import HoverUI from './hover/HoverUI.vue'
import CompletionUI from './completion/CompletionUI.vue'
import DiagnosticsUI from './diagnostics/DiagnosticsUI.vue'
import ContextMenuUI from './context-menu/ContextMenuUI.vue'
import InputHelperUI from './input-helper/InputHelperUI.vue'
import InlayHintUI from './inlay-hint/InlayHintUI.vue'
import DropIndicatorUI from './drop-indicator/DropIndicatorUI.vue'
import ExecutionLocationUI from './execution-location/ExecutionLocationUI.vue'
import DocumentTabs from './document-tab/DocumentTabs.vue'
import CodeEditorSettings from './CodeEditorSettings.vue'
import { useUserLocalStorage } from '@/utils/user-storage'

const props = withDefaults(
  defineProps<{
    codeFilePath: string
    bottomInset?: number
    simpleMode?: boolean
    apiReferenceEnabled?: boolean
    readOnly?: boolean
    readOnlyMessage?: LocaleMessage
  }>(),
  {
    apiReferenceEnabled: true,
    bottomInset: 0,
    readOnlyMessage: () => ({ en: 'Cannot edit in read-only editor', zh: '无法在只读编辑器中编辑' })
  }
)

const i18n = useI18n()
const codeEditor = useCodeEditor()
const invokeRenameModal = useModal(RenameModal)

async function rename(textDocumentId: TextDocumentIdentifier, position: Position, range: Range): Promise<void> {
  const textDocument = codeEditor.getTextDocument(textDocumentId)
  if (textDocument == null) throw new Error(`Text document (${textDocumentId.uri}) not found`)
  const name = textDocument.getValueInRange(range)
  await invokeRenameModal({
    target: {
      name,
      validateName: validateXGoIdentifierName,
      applyName: (newName: string) =>
        codeEditor.history.doAction({ name: { en: 'Rename', zh: '重命名' } }, () =>
          codeEditor.rename(textDocumentId, position, newName)
        ),
      inputTip: getXGoIdentifierNameTip(),
      warning: await codeEditor.getRenameWarning()
    }
  })
}

const uiRef = computed(() => {
  const mainTextDocumentId = getTextDocumentId(props.codeFilePath)
  return new CodeEditorUIController(mainTextDocumentId, codeEditor, i18n, {
    renameHandler: rename,
    simpleMode: props.simpleMode,
    isReadOnly: () => props.readOnly ?? false
  })
})

const apiReferenceVisible = computed(() => {
  const controller = uiRef.value.apiReferenceController
  // Keep the panel mounted while loading or showing an error; hide only completed empty results.
  return props.apiReferenceEnabled && controller.items?.length !== 0
})

const initialFontSize = 12
const fontSize = props.simpleMode ? ref(16) : useUserLocalStorage('spx-gui-code-font-size', initialFontSize)
const wordWrap = props.simpleMode ? ref(true) : useUserLocalStorage('builder-code-editor-word-wrap', false)

const monacoEditorOptions = computed<monaco.editor.IStandaloneEditorConstructionOptions>(() => ({
  language: 'xgo',
  theme,
  tabSize,
  insertSpaces,
  fontSize: fontSize.value,
  wordWrap: wordWrap.value ? 'on' : 'off',
  contextmenu: false,
  padding: { bottom: props.bottomInset ?? 0 },
  readOnly: props.readOnly ?? false,
  readOnlyMessage: { value: i18n.t(props.readOnlyMessage) }
}))

const monacoEditorRef = shallowRef<MonacoEditor | null>(null)

watchEffect(() => {
  monacoEditorRef.value?.updateOptions({
    padding: { bottom: props.bottomInset ?? 0 },
    wordWrap: wordWrap.value ? 'on' : 'off',
    readOnly: props.readOnly ?? false,
    readOnlyMessage: { value: i18n.t(props.readOnlyMessage) }
  })
})

async function handleMonacoEditorInit(editor: MonacoEditor) {
  monacoEditorRef.value = editor
}

const handleMonacoEditorDrag = throttle((clientPoint: { x: number; y: number } | null) => {
  const ui = uiRef.value
  if (props.readOnly) return
  if (clientPoint == null) {
    ui.dropIndicatorController.setDropPosition(null)
    return
  }
  const target = ui.editor.getTargetAtClientPoint(clientPoint.x, clientPoint.y)
  if (target == null || target.position == null) {
    ui.dropIndicatorController.setDropPosition(null)
    return
  }
  const position = fromMonacoPosition(target.position)
  ui.dropIndicatorController.setDropPosition(position)
}, 50)

function handleMonacoEditorDragOver(e: DragEvent) {
  e.preventDefault()
  handleMonacoEditorDrag({
    x: e.clientX,
    y: e.clientY
  })
}

function handleMonacoEditorDragLeave(e: DragEvent) {
  e.preventDefault()
  handleMonacoEditorDrag(null)
}

async function handleMonacoEditorDrop(e: DragEvent) {
  e.preventDefault()

  const ui = uiRef.value
  ui.dropIndicatorController.setDropPosition(null)
  handleMonacoEditorDrag.cancel()
  if (props.readOnly || e.dataTransfer == null) return

  const target = ui.editor.getTargetAtClientPoint(e.clientX, e.clientY)
  if (target == null || target.position == null) return
  const position = fromMonacoPosition(target.position)
  const range = { start: position, end: position }
  const ddi = getDdiDragData(e.dataTransfer)
  if (ddi != null) {
    await codeEditor.history.doAction({ name: { en: 'Insert code', zh: '插入代码' } }, () =>
      ui.insertDefinition(ddi, range)
    )
    return
  }
  const dataTextPlain = e.dataTransfer.getData('text/plain')
  if (dataTextPlain !== '') {
    await codeEditor.history.doAction({ name: { en: 'Insert code', zh: '插入代码' } }, () =>
      ui.insertText(dataTextPlain, range)
    )
    return
  }
}

const loading = ref(true)
useRegisterLoading(loading)

watch(
  uiRef,
  async (ui, _, onCleanUp) => {
    loading.value = true
    const signal = getCleanupSignal(onCleanUp)
    signal.addEventListener('abort', () => ui.dispose())

    const editor = await untilNotNull(monacoEditorRef)
    signal.throwIfAborted()

    await untilTaskScheduled('user-visible', signal)
    ui.init(editor)

    ui.editor.onDidChangeConfiguration((e) => {
      const fontSizeId = ui.monaco.editor.EditorOption.fontSize
      if (e.hasChanged(fontSizeId)) {
        fontSize.value = ui.editor.getOptions().get(fontSizeId)
      }
      const wordWrapId = ui.monaco.editor.EditorOption.wordWrap
      if (e.hasChanged(wordWrapId)) {
        wordWrap.value = ui.editor.getOptions().get(wordWrapId) === 'on'
      }
    })

    codeEditor.attachUI(ui)
    loading.value = false
    signal.addEventListener('abort', () => {
      codeEditor.detachUI(ui)
    })
  },
  { immediate: true }
)

const codeEditorUICtx = computedShallowReactive<CodeEditorUICtx>(() => ({
  ui: uiRef.value
}))
provide(codeEditorUICtxInjectionKey, codeEditorUICtx)

// TOOD: use percentage instead of px as default width
const defaultSidebarWidth = 280 // px
const minSidebarWidth = 160 // px
const minMonacoEditorWidth = 200 // px
const codeEditorEl = ref<HTMLDivElement>()
const resizeHandleEl = ref<HTMLDivElement>()
const editorToolsEl = ref<HTMLElement | null>(null)
const editorSize = useContentSize(() => codeEditorEl.value ?? null)
const editorToolsSize = useContentSize(editorToolsEl)
const sidebarWidth = useUserLocalStorage(
  props.simpleMode ? 'builder-simple-code-editor-sidebar-width' : 'spx-code-editor-sidebar-width',
  defaultSidebarWidth
)
const isResizing = ref(false)
const maxSidebarWidth = computed(() =>
  editorSize.value == null
    ? defaultSidebarWidth
    : Math.max(
        0,
        editorSize.value.width -
          minMonacoEditorWidth -
          (editorToolsSize.value == null ? 0 : editorToolsEl.value?.offsetWidth ?? 0)
      )
)
const resolvedSidebarWidth = computed(() => Math.min(sidebarWidth.value, maxSidebarWidth.value))

watchEffect((onCleanup) => {
  if (resizeHandleEl.value == null) return
  const signal = getCleanupSignal(onCleanup)
  let resizing = {
    initialClientX: 0,
    initialWidth: 0,
    maxWidth: 0
  }
  function handleMouseMove(e: MouseEvent) {
    const offset = e.clientX - resizing.initialClientX
    const width = resizing.initialWidth + (props.simpleMode ? offset : -offset)
    sidebarWidth.value = Math.min(Math.max(minSidebarWidth, width), resizing.maxWidth)
  }
  function endResizing() {
    isResizing.value = false
    window.removeEventListener('mousemove', handleMouseMove)
    window.removeEventListener('mouseup', endResizing)
  }
  resizeHandleEl.value.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      isResizing.value = true
      resizing = {
        initialClientX: e.clientX,
        initialWidth: resolvedSidebarWidth.value,
        maxWidth: maxSidebarWidth.value
      }
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', endResizing)
    },
    { signal }
  )
  signal.addEventListener('abort', endResizing)
})

function zoomIn() {
  uiRef.value.editor.trigger('keyboard', `editor.action.fontZoomIn`, {})
}

function zoomOut() {
  uiRef.value.editor.trigger('keyboard', `editor.action.fontZoomOut`, {})
}

function zoomReset() {
  uiRef.value.editor.updateOptions({ fontSize: initialFontSize })
  uiRef.value.editor.trigger('keyboard', `editor.action.fontZoomReset`, {})
}

// This ensures popovers (like tooltips or dropdowns) are children of the code editor element.
// When the code editor is hidden (e.g., switching tabs), the popovers are hidden with it.
// Fixes: https://github.com/goplus/builder/issues/2521
providePopupContainer(codeEditorEl)
</script>

<template>
  <div
    ref="codeEditorEl"
    class="relative flex min-h-0 flex-[1_1_0] justify-stretch"
    :class="{ 'pr-3': simpleMode }"
    :style="{ userSelect: isResizing ? 'none' : undefined }"
  >
    <aside
      v-if="apiReferenceVisible"
      class="relative flex min-h-0 min-w-0 flex-none flex-col"
      :class="simpleMode ? 'border-r border-r-dividing-line-2' : 'order-3 border-l border-l-dividing-line-2'"
      :style="{ flexBasis: `${resolvedSidebarWidth}px` }"
    >
      <APIReferenceUI
        class="flex-[1_1_0]"
        :controller="uiRef.apiReferenceController"
        :simple-mode="simpleMode"
        :horizontal-categories="!simpleMode"
        :disabled="readOnly"
      />
    </aside>
    <div
      v-if="apiReferenceVisible"
      ref="resizeHandleEl"
      v-radar="{ name: 'resize-handle', desc: 'Drag to resize the sidebar' }"
      class="absolute z-10 h-full w-3.25 cursor-col-resize transition-colors hover:bg-black/5"
      :class="{
        'bg-black/10': isResizing,
        '-translate-x-1/2': simpleMode,
        'translate-x-1/2': !simpleMode
      }"
      :style="simpleMode ? { left: `${resolvedSidebarWidth}px` } : { right: `${resolvedSidebarWidth}px` }"
    ></div>
    <MonacoEditorComp
      v-radar="{ name: 'code-text-editor', desc: 'Text editor for code' }"
      class="my-3 min-w-0 flex-[1_1_0]"
      :class="{ 'code-editor-read-only': readOnly }"
      :monaco="codeEditor.monaco"
      :options="monacoEditorOptions"
      @init="handleMonacoEditorInit"
      @dragover="handleMonacoEditorDragOver"
      @dragleave="handleMonacoEditorDragLeave"
      @drop="handleMonacoEditorDrop"
    />
    <HoverUI :controller="uiRef.hoverController" />
    <CompletionUI v-if="!readOnly" :controller="uiRef.completionController" />
    <DiagnosticsUI :controller="uiRef.diagnosticsController" />
    <ContextMenuUI v-if="!readOnly" :controller="uiRef.contextMenuController" />
    <InputHelperUI v-if="!readOnly" :controller="uiRef.inputHelperController" />
    <InlayHintUI :controller="uiRef.inlayHintController" />
    <DropIndicatorUI :controller="uiRef.dropIndicatorController" />
    <ExecutionLocationUI v-if="props.simpleMode" />
    <aside
      v-if="!simpleMode"
      ref="editorToolsEl"
      class="flex min-h-0 min-w-0 flex-none flex-col justify-between gap-10 px-2 py-3"
      :style="{ paddingBottom: `calc(0.75rem + ${bottomInset}px)` }"
    >
      <DocumentTabs class="min-h-0 flex-[0_1_auto]" />
      <CodeEditorSettings v-model:word-wrap="wordWrap" @in="zoomIn" @out="zoomOut" @reset="zoomReset" />
    </aside>
  </div>
</template>

<style scoped>
/* Monaco 0.52's internal message DOM: recheck these selectors on upgrades. */
.code-editor-read-only :deep(.monaco-editor-overlaymessage) {
  isolation: isolate;
  width: max-content;
  padding-bottom: 9px;
  /* Compensate for Monaco's -6px margin, then offset by 4px in each direction. */
  transform: translate(10px, 4px);
}

.code-editor-read-only :deep(.monaco-editor-overlaymessage.below) {
  padding-top: 9px;
  padding-bottom: 0;
}

.code-editor-read-only :deep(.monaco-editor-overlaymessage::before) {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  /* Nine-slicing keeps the corners and tail fixed as the message wraps. */
  border: solid transparent;
  border-width: 8px 8px 21px 16px;
  border-image: url('./read-only-message-bubble.svg') 8 8 21 16 fill / 8px 8px 21px 16px;
  filter: drop-shadow(0 2px 6px rgb(0 0 0 / 8%));
}

.code-editor-read-only :deep(.monaco-editor-overlaymessage.below::before) {
  transform: scaleY(-1);
}

.code-editor-read-only :deep(.monaco-editor-overlaymessage .message) {
  box-sizing: border-box;
  max-width: 320px;
  padding: 7px var(--ui-spacing-md);
  border: 0;
  background: transparent;
  color: var(--ui-color-grey-1000);
  font-family: var(--ui-font-family-main);
  font-size: var(--ui-font-size-base);
  line-height: 1.5;
  overflow-wrap: break-word;
  text-wrap: pretty;
}

/* Hide Monaco's triangular anchors, including its more specific .below rule. */
.code-editor-read-only :deep(.monaco-editor-overlaymessage .anchor) {
  display: none !important;
}
</style>
