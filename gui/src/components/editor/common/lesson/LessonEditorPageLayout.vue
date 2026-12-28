<script setup lang="ts">
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
import LessonEditorStateProvider, { type ILessonEditorState } from './LessonEditorStateProvider.vue'

defineProps<{ state: ILessonEditorState }>()
</script>

<template>
  <LessonEditorStateProvider :state="state">
    <EditorPageLayout class="h-full min-h-0">
      <slot />
    </EditorPageLayout>
  </LessonEditorStateProvider>
</template>
