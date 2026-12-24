<script lang="ts">
import type { GameProject } from '@/models/game/project'
import { useSignedIn } from '@/stores/user'
import EditorStateProvider, { useEditorState } from '../common/EditorStateProvider.vue'
import { useCreateEditing, type Editing } from '../common/editing'
import { History } from '../common/history'
import { GameEditorState } from './editor-state'
import type { GenState } from './gen'

/** Borrow the lesson session when embedded. Previews own an isolated effect-free session. */
export function useCreateGameEditorState() {
  const createEditing = useCreateEditing()
  const signedIn = useSignedIn()
  return (project: GameProject, options: { editing: Editing; history: History } | { genState?: GenState } = {}) => {
    if ('editing' in options) return new GameEditorState(project, options.editing, options.history, signedIn)
    const editing = createEditing(project)
    const state = new GameEditorState(project, editing, new History(project, editing.mutex), signedIn, options.genState)
    state.addDisposable(editing)
    return state
  }
}

export function useGameEditorState() {
  const state = useEditorState()
  if (!(state instanceof GameEditorState)) throw new Error('Expected Game editor state')
  return state
}
</script>

<script setup lang="ts">
defineProps<{ state: GameEditorState }>()
</script>

<template>
  <EditorStateProvider :state="state"><slot /></EditorStateProvider>
</template>
