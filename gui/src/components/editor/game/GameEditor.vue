<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { followQuery } from '@/utils/query'
import { usePublishProject } from '@/components/project/game'
import { useGameEditorState } from './GameEditorStateProvider.vue'
import { CodeEditorProvider } from './spx-code-editor'
import GameEditorView from './GameEditorView.vue'

const state = useGameEditorState()
const publishProject = usePublishProject()
const handlePublishProject = useMessageHandle(() => publishProject(state.project, state.editing), {
  en: 'Failed to publish project',
  zh: '发布项目失败'
}).fn

watch(
  () => state.publishRequested,
  (requested) => {
    if (!requested) return
    state.clearPublishRequest()
    handlePublishProject()
  },
  { immediate: true }
)

const codeEditorProviderRef = useTemplateRef<InstanceType<typeof CodeEditorProvider>>('codeEditorProvider')
defineExpose({ initQuery: followQuery(() => codeEditorProviderRef.value?.initQuery) })
</script>

<template>
  <CodeEditorProvider ref="codeEditorProvider">
    <GameEditorView />
  </CodeEditorProvider>
</template>
