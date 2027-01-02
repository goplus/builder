<script lang="ts">
import { inject, provide, type InjectionKey } from 'vue'
import type { IEditorState } from './editor-state'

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
