<script lang="ts">
import type { CloudEditing } from '../editing'
import type { Course } from '@/apis/course'
import EditorStateProvider, { useEditorState, type IEditorState } from '../EditorStateProvider.vue'

export interface ILessonEditorState extends IEditorState {
  readonly editing: CloudEditing
  /** The course this lesson is opened from, or null when editing it independently. */
  readonly course: Course | null
}

function isLessonEditorState(state: IEditorState): state is ILessonEditorState {
  return 'course' in state
}

export function useLessonEditorState() {
  const state = useEditorState()
  if (!isLessonEditorState(state)) throw new Error('Expected Lesson editor state')
  return state
}
</script>

<script setup lang="ts">
defineProps<{ state: ILessonEditorState }>()
</script>

<template>
  <EditorStateProvider :state="state"><slot /></EditorStateProvider>
</template>
