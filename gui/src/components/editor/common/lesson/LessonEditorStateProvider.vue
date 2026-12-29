<script lang="ts">
import EditorStateProvider, { useEditorState } from '../EditorStateProvider.vue'
import { LessonEditorState } from './editor-state'

export function useLessonEditorState(): LessonEditorState {
  const state = useEditorState()
  if (!(state instanceof LessonEditorState)) throw new Error('Expected Lesson editor state')
  return state
}
</script>

<script setup lang="ts">
defineProps<{ state: LessonEditorState }>()
</script>

<template>
  <EditorStateProvider :state="state"><slot /></EditorStateProvider>
</template>
