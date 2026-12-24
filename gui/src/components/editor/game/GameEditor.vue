<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { followQuery } from '@/utils/query'
import { CodeEditorProvider } from './spx-code-editor'
import GameEditorView from './GameEditorView.vue'

const codeEditorProviderRef = useTemplateRef<InstanceType<typeof CodeEditorProvider>>('codeEditorProvider')
defineExpose({ initQuery: followQuery(() => codeEditorProviderRef.value?.initQuery) })
</script>

<template>
  <CodeEditorProvider ref="codeEditorProvider">
    <GameEditorView />
  </CodeEditorProvider>
</template>
