import { inject, provide, type InjectionKey } from 'vue'
import type { IProject } from '@/models/project'
import type { Editing } from './editing'
import type { History } from './history'

export interface EditorContext {
  project: IProject
  editing: Editing
  /** An embedded editor shares the host's history even when editing a different project. */
  history: History
}

const key: InjectionKey<EditorContext> = Symbol('editor-context')

export function provideEditorContext(context: EditorContext) {
  provide(key, context)
}

export function useEditorContext() {
  const context = inject(key)
  if (context == null) throw new Error('Missing editor context')
  return context
}
