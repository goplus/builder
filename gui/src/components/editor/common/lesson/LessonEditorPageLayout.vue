<script setup lang="ts">
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
import LessonEditorStateProvider from './LessonEditorStateProvider.vue'
import type { LessonEditorState } from './editor-state'

defineProps<{ state: LessonEditorState }>()
</script>

<template>
  <LessonEditorStateProvider :state="state">
    <EditorPageLayout class="h-full min-h-0">
      <slot />
    </EditorPageLayout>
  </LessonEditorStateProvider>
</template>
