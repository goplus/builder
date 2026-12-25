/**
 * @desc Generic context definitions for XGo Code Editor.
 * No spx-specific knowledge should be imported here.
 */

import { computed, inject, provide, toValue, type InjectionKey, type WatchSource } from 'vue'
import type { CodeEditor } from './code-editor'
const codeEditorInjectionKey: InjectionKey<WatchSource<CodeEditor | null>> = Symbol('code-editor')

export function useProvideCodeEditor(editorSource: WatchSource<CodeEditor | null>) {
  provide(codeEditorInjectionKey, editorSource)
}

export function useCodeEditorRef() {
  const local = inject(codeEditorInjectionKey, null)
  return computed(() => toValue(local) ?? null)
}

/** Inject the code editor instance directly. Throws if it is not available. */
export function useCodeEditor(): CodeEditor {
  const ref = useCodeEditorRef()
  if (ref.value == null) throw new Error('CodeEditor not available')
  return ref.value
}
