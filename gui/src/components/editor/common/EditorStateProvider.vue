<script lang="ts">
import { inject, provide, type InjectionKey } from 'vue'
import type { IProject } from '@/models/project'
import type { Editing } from './editing'
import type { History } from './history'

export interface EditorState {
  readonly project: IProject
  readonly editing: Editing
  /** An embedded editor shares the host's history even when editing a different project. */
  readonly history: History
}

const key: InjectionKey<EditorState> = Symbol('editor-state')

export function provideEditorState(state: EditorState) {
  provide(key, state)
}

export function useEditorState() {
  const state = inject(key)
  if (state == null) throw new Error('Missing editor state')
  return state
}
</script>

<script setup lang="ts">
import { UIModalProvider } from '@/components/ui/modal'

const props = defineProps<{ state: EditorState }>()
provideEditorState(props.state)
</script>

<template>
  <UIModalProvider><slot /></UIModalProvider>
</template>
