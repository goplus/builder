<script lang="ts">
import { inject, provide, type InjectionKey } from 'vue'
import EditorStateProvider from '../common/EditorStateProvider.vue'
import type { GameEditorState } from './editor-state'

const key: InjectionKey<GameEditorState> = Symbol('game-editor-state')

export function useGameEditorState() {
  const state = inject(key)
  if (state == null) throw new Error('Missing Game editor state')
  return state
}
</script>

<script setup lang="ts">
const props = defineProps<{ state: GameEditorState }>()
provide(key, props.state)
</script>

<template>
  <EditorStateProvider :state="state"><slot /></EditorStateProvider>
</template>
