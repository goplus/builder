<script lang="ts">
import type { GameProject } from '@/models/game/project'
import EditorStateProvider, { useEditorState } from '../common/EditorStateProvider.vue'
import { useCreateEditing, type ILocalCache } from '../common/editing'
import { History } from '../common/history'
import { GameEditorState } from './editor-state'
import type { GenState } from './editor-state/gen'

export function useCreateGameEditorState(localCache?: ILocalCache) {
  const createEditing = useCreateEditing(localCache)
  return (
    project: GameProject,
    { history = new History(project), genState }: { history?: History; genState?: GenState } = {}
  ) => {
    const editing = createEditing(project)
    const state = new GameEditorState(project, editing, history, genState)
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
