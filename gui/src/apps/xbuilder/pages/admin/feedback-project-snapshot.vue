<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { DefaultException } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { composeQuery, followQuery, useQueryV2, type QueryRet } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import * as feedbackAdminApis from '@/apis/admin/feedback'
import EditorPageQueryOverlay from '@/components/editor/common/EditorPageQueryOverlay.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import { getProjectEditorPageComponent } from '@/components/editor/project-editor'
import { loadProjectSnapshot, projectSnapshotUrlSchema } from '@/components/feedback/project-snapshot'

const props = defineProps<{ feedbackID: string; inEditorPath: string | string[] }>()
const { t } = useI18n()
const snapshotQuery = useQueryV2({
  queryKey: () => [props.feedbackID],
  queryFn: async (ctx) => {
    const feedbackID = props.feedbackID

    ctx.reporter.startAutoReport(1000, { signal: ctx.signal })
    const feedback = await feedbackAdminApis.getFeedback(feedbackID)
    ctx.signal.throwIfAborted()
    const snapshotUrl = projectSnapshotUrlSchema.safeParse(feedback.context?.projectSnapshotUrl)
    if (!snapshotUrl.success)
      throw new DefaultException({
        en: 'No project snapshot is available for this feedback',
        zh: '该反馈没有可用的项目快照'
      })
    const { metadata, files } = await loadProjectSnapshot(snapshotUrl.data, ctx.signal)
    const displayName = t({ en: 'Project snapshot', zh: '项目快照' })
    const component = await getProjectEditorPageComponent(metadata.type)
    return { component, projectData: { metadata: { ...metadata, displayName }, files } }
  },
  failureSummaryMessage: { en: 'Failed to load project snapshot', zh: '加载项目快照失败' }
})
const snapshot = snapshotQuery.data
const page = useTemplateRef<{ initQuery: QueryRet<unknown> }>('page')
const editorQuery = followQuery(() => page.value?.initQuery)
const initQuery = useQueryV2({
  queryFn: (ctx) => Promise.all([composeQuery(ctx, snapshotQuery), composeQuery(ctx, editorQuery)])
})
useRegisterLoading(initQuery.isLoading)
</script>
<template>
  <EditorPageQueryOverlay :query="initQuery" class="h-full w-full">
    <template #overlay-header><NavbarWrapper /></template>
    <component
      :is="snapshot.component"
      v-if="snapshot != null"
      :key="feedbackID"
      ref="page"
      :project-data="snapshot.projectData"
      :in-editor-path="inEditorPath"
    />
  </EditorPageQueryOverlay>
</template>
