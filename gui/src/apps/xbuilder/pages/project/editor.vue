<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getProjectEditorRouteParams, isSameProjectIdentifier, type ProjectIdentifier } from '@/utils/project-route'
import { composeQuery, followQuery, useQueryV2, type QueryRet } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { ProjectType } from '@/apis/project'
import { useCloudStorage } from '@/stores/cloud'
import { useSignedIn } from '@/stores/user'
import EditorPageQueryOverlay from '@/components/editor/common/EditorPageQueryOverlay.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'

const props = defineProps<{
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
}>()

const router = useRouter()
const signedIn = useSignedIn()
const cloudStorage = useCloudStorage()
const cloudRecordQuery = useQueryV2({
  queryKey: () => [props.ownerNameInput, props.projectNameInput, signedIn.username],
  queryFn: ({ reporter, signal }) => {
    reporter.startAutoReport(1000, { signal })
    return cloudStorage.openWithLocalBackup(props.ownerNameInput, props.projectNameInput, signal)
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

function syncProjectRoute(project: ProjectIdentifier) {
  const { params, query, hash } = router.currentRoute.value
  const { ownerNameInput, projectNameInput } = params
  if (typeof ownerNameInput !== 'string' || typeof projectNameInput !== 'string') return
  if (isSameProjectIdentifier(project, { owner: ownerNameInput, name: projectNameInput })) return
  return router.replace({ params: getProjectEditorRouteParams(params, project), query, hash })
}

const cloudRecord = cloudRecordQuery.data
// The editor may set its default subpath while the address replacement is pending.
watch([cloudRecord, () => props.inEditorPath], ([record]) => {
  if (record != null) void syncProjectRoute(record.data)
})

async function getProjectEditorPageComponent(type: ProjectType) {
  switch (type) {
    case ProjectType.Game:
      return (await import('@/components/editor/game/GameProjectEditorPage.vue')).default
    case ProjectType.GuidedLesson:
      return (await import('@/components/editor/guided-lesson/GuidedLessonProjectEditorPage.vue')).default
    case ProjectType.PlaygroundLesson:
      return (await import('@/components/editor/playground-lesson/PlaygroundLessonProjectEditorPage.vue')).default
    default:
      throw new Error(`Unsupported project type: ${type}`)
  }
}

const editorPageComponentQuery = useQueryV2({
  queryFn: async (ctx) => {
    const record = await composeQuery(ctx, cloudRecordQuery)
    return getProjectEditorPageComponent(record.data.type)
  },
  failureSummaryMessage: { en: 'Failed to load editor', zh: '加载编辑器失败' }
})
const editorPageComponent = editorPageComponentQuery.data
const editorPage = useTemplateRef<{ initQuery: QueryRet<unknown> }>('editorPage')
const editorPageInitQuery = followQuery(() => editorPage.value?.initQuery)
const initQuery = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, editorPageComponentQuery, [{ en: 'Loading project...', zh: '加载项目中...' }]),
      composeQuery(ctx, editorPageInitQuery, [{ en: 'Loading editor...', zh: '加载编辑器中...' }])
    ])
})
useRegisterLoading(initQuery.isLoading)
</script>

<template>
  <EditorPageQueryOverlay :query="initQuery" class="h-full w-full">
    <template #overlay-header>
      <NavbarWrapper />
    </template>
    <component
      :is="editorPageComponent"
      v-if="editorPageComponent != null && cloudRecord != null"
      ref="editorPage"
      v-bind="props"
      :cloud-record="cloudRecord"
      @project-renamed="syncProjectRoute"
    />
  </EditorPageQueryOverlay>
</template>
