<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getProjectEditorRouteParams, isSameProjectIdentifier, type ProjectIdentifier } from '@/utils/project-route'
import { composeQuery, followQuery, useQueryV2, type QueryRet } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { ProjectType } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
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
// Keep the regular editor available for PR reviewers without a cloud account.
const localEditor = computed(() => props.ownerNameInput === '~demo' && props.projectNameInput === 'assets')
const projectQuery = useQueryV2({
  queryFn: ({ reporter, signal }) => {
    if (localEditor.value) return Promise.resolve(null)
    const { username } = signedIn
    reporter.startAutoReport(1000, { signal })
    return cloudHelpers.load(
      props.ownerNameInput,
      props.projectNameInput,
      (project) => username !== project.owner,
      signal
    )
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

const projectData = projectQuery.data
// The editor may set its default subpath while the address replacement is pending.
watch([projectData, () => props.inEditorPath], ([project]) => {
  if (project != null) void syncProjectRoute(project.metadata)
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
    const projectData = await composeQuery(ctx, projectQuery)
    return getProjectEditorPageComponent(projectData?.metadata.type ?? ProjectType.Game)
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
      composeQuery(ctx, editorPageInitQuery)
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
      v-if="editorPageComponent != null && (projectData != null || localEditor)"
      ref="editorPage"
      v-bind="props"
      :project-data="projectData"
      @project-renamed="syncProjectRoute"
    />
  </EditorPageQueryOverlay>
</template>
