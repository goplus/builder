<script lang="ts">
import type { CloudRecordWithLocalBackup } from '@/models/common/cloud/storage'
import type { GameProject } from '@/models/game/project'
import { useNetwork } from '@/utils/network'
import { useSignedIn } from '@/stores/user'
import EditorStateProvider, { useEditorState } from '../common/EditorStateProvider.vue'
import { useCreateEditing, type IEditing } from '../common/editing'
import { GameEditorState } from './editor-state'
import type { GenState } from './editor-state/gen'

type Options = {
  /** Reuse an existing session without taking ownership of it. */
  editing?: IEditing
  /** The game's own cloud identity. A new session uses this record for loading and saving. */
  cloudRecord?: CloudRecordWithLocalBackup
  /** Reuse an existing generation state without taking ownership of it. */
  genState?: GenState
}

/** The caller loads the project if needed and initializes newly created sessions. */
export function useCreateGameEditorState() {
  const { isOnline } = useNetwork()
  const createEditing = useCreateEditing(isOnline)
  const signedIn = useSignedIn()
  return (project: GameProject, options: Options = {}) => {
    const { cloudRecord = null, genState } = options
    const editing = options.editing ?? createEditing(project, cloudRecord)
    const state = new GameEditorState(project, editing, cloudRecord, signedIn, isOnline, genState)
    if (options.editing == null) state.addDisposable(editing)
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
