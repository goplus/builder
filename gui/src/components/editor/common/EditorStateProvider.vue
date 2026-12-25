<script lang="ts">
import { inject, provide, type InjectionKey } from 'vue'
import type { IProject, ProjectSerialized } from '@/models/project'
import type { CloudProject } from '@/models/common/cloud/storage'
import type { Editing } from './editing'
import type { History } from './history'

/** Represents a single project editing session through the state common to all project types. */
export interface IEditorState {
  /** The project being edited here, which may be embedded in another project. */
  readonly project: IProject
  /** Manages loading, dirty tracking and saving for this project. */
  readonly editing: Editing
  /** Records edits made in this editor and supports undo and redo. */
  readonly history: History
  /** Finish pending edits before taking a copy of the project. */
  flushEdits(): Promise<void>
  /** Finish edits and persist the resulting draft. */
  flushSaving(): Promise<void>
  /** Finish edits and serialize this editor’s project. */
  export(): Promise<ProjectSerialized>
}

export interface CloudEditorState<P extends IProject = IProject> extends IEditorState {
  readonly project: P
  readonly cloudProject: CloudProject
}

const key: InjectionKey<() => IEditorState> = Symbol('editor-state')

/** For components used both inside and outside an editor. Returns null when no editor state is provided. */
export function useOptionalEditorState() {
  return inject(key, null)?.() ?? null
}

/** For components that require an editor. Throws when no editor state is provided. */
export function useEditorState() {
  const state = useOptionalEditorState()
  if (state == null) throw new Error('Missing editor state')
  return state
}
</script>

<script setup lang="ts">
import { useRemountKey } from '@/utils/utils'
import { UIModalProvider } from '@/components/ui/modal'

const props = defineProps<{ state: IEditorState }>()
provide(key, () => props.state)

// Consumers capture the state during setup. Remount them and their modals when it changes.
const subtreeKey = useRemountKey(() => props.state)
</script>

<template>
  <UIModalProvider :key="subtreeKey"><slot /></UIModalProvider>
</template>
