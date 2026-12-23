<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useI18n } from '@/utils/i18n'
import { composeQuery, followQuery, useQueryV2 } from '@/utils/query'
import EditorContextProvider from './EditorContextProvider.vue'
import GameEditorView from './GameEditorView.vue'
import type { GameEditorContext } from './editor-state'
import { CodeEditorProvider, loadMonaco } from './spx-code-editor'

defineProps<{ context: GameEditorContext | null }>()
const i18n = useI18n()
const monacoQuery = useQueryV2({
  queryFn: ({ reporter, signal }) => {
    reporter.startAutoReport(1000, { signal })
    return loadMonaco(i18n.lang.value)
  },
  failureSummaryMessage: { en: 'Failed to load code editor', zh: '加载代码编辑器失败' }
})
const codeEditorProviderRef = useTemplateRef<InstanceType<typeof CodeEditorProvider>>('codeEditorProvider')
const codeEditorQuery = followQuery(() => codeEditorProviderRef.value?.initQuery)
const initQuery = useQueryV2({
  queryFn: async (ctx) => {
    const [, editor] = await Promise.all([composeQuery(ctx, monacoQuery), composeQuery(ctx, codeEditorQuery)])
    return editor
  }
})
defineExpose({ initQuery })
</script>

<template>
  <EditorContextProvider
    v-if="context != null && monacoQuery.data.value != null"
    :key="context.state.key"
    :context="context"
  >
    <CodeEditorProvider ref="codeEditorProvider" :monaco="monacoQuery.data.value">
      <GameEditorView />
    </CodeEditorProvider>
  </EditorContextProvider>
</template>
