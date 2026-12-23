<script setup lang="ts">
import { provide, onUnmounted, useTemplateRef, type Component } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { followQuery, type QueryRet } from '@/utils/query'
import { useI18n } from '@/utils/i18n'
import { useRegisterLoading } from '@/utils/readiness'
import { UIButton } from '@/components/ui'
import EditorPageQueryOverlay from '../common/EditorPageQueryOverlay.vue'
import { directoryKey } from './context'
import type { DirectorySession } from './session'

const props = defineProps<{
  directory: DirectorySession
  page: Component
  inEditorPath: string | string[]
}>()
const { directory } = props
provide(directoryKey, directory)
const editor = useTemplateRef<{ initQuery: QueryRet<unknown> }>('editor')
const query = followQuery(() => editor.value?.initQuery)
useRegisterLoading(query.isLoading)
const { t } = useI18n()
const controller = new AbortController()
const { signal } = controller
onUnmounted(() => controller.abort())
window.addEventListener(
  'beforeunload',
  (e) => {
    if (directory.status.pending) e.preventDefault()
  },
  { signal }
)
onBeforeRouteLeave(async () => {
  if (!directory.status.pending) return true
  try {
    await directory.sync()
    return true
  } catch {
    return window.confirm(t({ en: 'Leave with unsaved edits?', zh: '仍有未保存的修改，确定离开？' }))
  }
})
const status = directory.status
</script>
<template>
  <div class="flex flex-col h-full">
    <div v-if="status.error" role="alert" class="flex flex-wrap items-center justify-center gap-2 p-2 bg-grey-200">
      <template v-if="status.conflicts.length">
        <span class="max-h-24 max-w-xl overflow-auto"
          >{{ t({ en: 'Conflicts', zh: '文件冲突' }) }} · {{ status.conflicts.join(', ') }}</span
        >
        <UIButton size="small" @click="directory.retry('editor')">{{
          t({ en: 'Keep editor versions', zh: '保留编辑器版本' })
        }}</UIButton>
        <UIButton size="small" @click="directory.retry('disk')">{{
          t({ en: 'Use disk versions', zh: '采用磁盘版本' })
        }}</UIButton>
      </template>
      <span v-else>{{ status.error }}</span>
      <UIButton size="small" @click="directory.retry()">{{ t({ en: 'Retry', zh: '重试' }) }}</UIButton>
    </div>
    <EditorPageQueryOverlay :query="query" class="flex-1 min-h-0 w-full" :inert="status.applying">
      <component
        :is="page"
        ref="editor"
        :project-data="null"
        owner-name-input=""
        :project-name-input="directory.name"
        :in-editor-path="inEditorPath"
      />
    </EditorPageQueryOverlay>
  </div>
</template>
