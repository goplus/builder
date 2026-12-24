<script lang="ts">
import { useTemplateRef } from 'vue'
import { useI18n } from '@/utils/i18n'
import { composeQuery, followQuery, useQueryV2, type QueryRet } from '@/utils/query'
import { CodeEditorProvider, loadMonaco, type Monaco, type CodeEditor } from './spx-code-editor'
import GameEditorView from './GameEditorView.vue'

/** Load Monaco in parallel with the host project, before its editor state is available. */
export function useGameEditor(refName: string) {
  const i18n = useI18n()
  const monacoQuery = useQueryV2({
    queryFn: ({ reporter, signal }) => {
      reporter.startAutoReport(1000, { signal })
      return loadMonaco(i18n.lang.value)
    },
    failureSummaryMessage: { en: 'Failed to load code editor', zh: '加载代码编辑器失败' }
  })
  const editor = useTemplateRef<{ initQuery: QueryRet<CodeEditor> }>(refName)
  const codeEditorQuery = followQuery(() => editor.value?.initQuery)
  const initQuery = useQueryV2({
    queryFn: async (ctx) => {
      const [, editor] = await Promise.all([composeQuery(ctx, monacoQuery), composeQuery(ctx, codeEditorQuery)])
      return editor
    }
  })
  return { monaco: monacoQuery.data, initQuery }
}
</script>

<script setup lang="ts">
defineProps<{ monaco: Monaco | null }>()
const provider = useTemplateRef<InstanceType<typeof CodeEditorProvider>>('provider')
defineExpose({ initQuery: followQuery(() => provider.value?.initQuery) })
</script>

<template>
  <CodeEditorProvider v-if="monaco != null" ref="provider" :monaco="monaco">
    <GameEditorView />
  </CodeEditorProvider>
</template>
